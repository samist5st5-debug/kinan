'use strict';
// Signed HTTPS update feed. The signed latest.json is the only source of a
// download URL, version and SHA-256; the detached Ed25519 signature is checked
// before the manifest is parsed. The installer is streamed to a private staging
// file, hashed while it is written, and re-hashed before it can be launched.
// The local update folder remains a separate, manual fallback.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  APP, CHANNELS, validateManifest, verifyDetached, sha256File, isFile, isLocalHttp
} = require('./update-manifest.js');

const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_SIGNATURE_BYTES = 8 * 1024;
const MAX_REDIRECTS = 5;
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;
// Release files live in a public binaries-only repository (the source repository is private, so its release
// files need a login). .github/workflows/release.yml publishes there; releases/latest/download follows the newest.
const DEFAULT_FEED_URL = 'https://github.com/kinanbrowser/kinan-updates/releases/latest/download';

function allowedFeedUrl(value, { allowFile = false, allowLocal = false } = {}) {
  try {
    const url = new URL(String(value));
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    if (allowFile && isFile(url.href)) return true;
    if (allowLocal && isLocalHttp(url.href)) return true;
    return false;
  } catch { return false; }
}

function allowedArtifactUrl(value, options = {}) {
  return allowedFeedUrl(value, options);
}

async function readLimited(response, maxBytes) {
  const length = Number(response?.headers?.get?.('content-length'));
  if (Number.isFinite(length) && length > maxBytes) throw Error('update-feed-size');
  const chunks = [];
  let size = 0;
  if (response?.body && typeof response.body[Symbol.asyncIterator] === 'function') {
    for await (const chunk of response.body) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) { try { await response.body.cancel?.(); } catch {} throw Error('update-feed-size'); }
      chunks.push(buffer);
    }
  } else {
    const buffer = Buffer.from(await response.arrayBuffer());
    size = buffer.length;
    if (size > maxBytes) throw Error('update-feed-size');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

// Electron's session.fetch (Chromium's network stack, which the app uses) rejects redirect:'manual' with "Redirect
// was cancelled", so every check failed in the installed app while plain Node fetch passed. Chromium follows the
// redirects itself (GitHub's release download goes to release-assets.githubusercontent.com) and the final address
// is checked against the same policy; a fetch that hands a redirect back instead is still followed here, by hand,
// at most MAX_REDIRECTS times. Nothing downloaded is trusted before its signature or SHA-256 is checked.
async function fetchFollowing(fetchImpl, url, { maxRedirects = MAX_REDIRECTS, ...init } = {}, allowed = () => false) {
  let current = String(url);
  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    if (!allowed(current)) throw Error('update-feed-url');
    const response = await fetchImpl(current, { ...init, redirect: 'follow' });
    const status = Number(response?.status);
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = response.headers?.get?.('location');
      try { await response.body?.cancel?.(); } catch {}
      if (!location) throw Error('update-feed-redirect');
      current = new URL(location, current).href;
      continue;
    }
    const finalUrl = typeof response?.url === 'string' && response.url ? response.url : current;
    if (!allowed(finalUrl)) { try { await response.body?.cancel?.(); } catch {} throw Error('update-feed-url'); }
    return { response, url: finalUrl };
  }
  throw Error('update-feed-redirect');
}

function createUpdateService({
  currentVersion, arch = process.arch, channel = 'stable', getFeedUrl,
  fetchImpl = global.fetch, userData, publicKeyFile, allowFile = false, allowLocal = false,
  safeMode = false, fsModule = fs, cryptoModule = crypto, onState = () => {}
}) {
  if (!CHANNELS.has(channel)) throw Error('invalid-update-channel');
  const feed = () => String(getFeedUrl?.() || DEFAULT_FEED_URL).replace(/\/+$/, '');
  const options = { allowFile, allowLocal };
  const state = {
    phase: 'idle', current: currentVersion, channel, feed: '', available: null,
    progress: 0, error: '', checkedAt: '', safeMode
  };
  let manifest = null, staged = null, controller = null, checking = null, downloading = null;
  const emit = () => { try { onState(snapshot()) } catch {} };
  const snapshot = () => ({
    ...state,
    available: state.available ? { ...state.available } : null,
    canCheck: !safeMode && !checking && !downloading,
    canDownload: !safeMode && !!manifest && !downloading && state.phase !== 'checking' && state.phase !== 'ready',
    canInstall: !safeMode && !!staged && state.phase === 'ready'
  });
  const fail = (code) => {
    state.phase = 'error'; state.error = String(code || 'update-feed-error'); state.progress = 0; emit(); return snapshot();
  };

  async function check({ userInitiated = false } = {}) {
    if (safeMode) return fail('safe-mode');
    if (checking) return checking;
    if (downloading) return snapshot();
    const base = feed();
    state.feed = base;
    if (!allowedFeedUrl(base, options)) return fail('update-feed-url');
    checking = Promise.resolve().then(async () => {
      state.phase = 'checking'; state.error = ''; state.progress = 0; emit();
      try {
        const manifestUrl = base + '/latest.json';
        const signatureUrl = base + '/latest.json.sig';
        const manifestResponse = await fetchFollowing(fetchImpl, manifestUrl, {
          cache: 'no-store', signal: AbortSignal.timeout(20000),
          headers: { Accept: 'application/json' }
        }, (url) => allowedFeedUrl(url, options));
        if (!manifestResponse.response?.ok) throw Error('update-feed-http');
        const bytes = await readLimited(manifestResponse.response, MAX_MANIFEST_BYTES);
        const signatureResponse = await fetchFollowing(fetchImpl, signatureUrl, {
          cache: 'no-store', signal: AbortSignal.timeout(20000),
          headers: { Accept: 'text/plain' }
        }, (url) => allowedFeedUrl(url, options));
        if (!signatureResponse.response?.ok) throw Error('update-feed-http');
        const signature = (await readLimited(signatureResponse.response, MAX_SIGNATURE_BYTES)).toString('utf8').trim();
        let key;
        try { key = cryptoModule.createPublicKey(fsModule.readFileSync(publicKeyFile, 'utf8')); }
        catch { throw Error('update-feed-key'); }
        if (!verifyDetached(bytes, signature, key)) throw Error('update-feed-signature');
        let parsed;
        try { parsed = JSON.parse(bytes.toString('utf8')); }
        catch { throw Error('update-feed-invalid'); }
        const errors = validateManifest(parsed, { version: currentVersion, arch, channel, allowFile, allowLocal });
        if (errors.includes('manifest is not newer than the running version')) throw Error('update-feed-older');
        if (errors.length) throw Error('update-feed-invalid');
        if (parsed.app !== APP) throw Error('update-feed-invalid');
        manifest = parsed;
        staged = null;
        state.available = {
          version: parsed.version, file: parsed.file, size: parsed.size,
          publishedAt: parsed.publishedAt || '', notes: String(parsed.notes || '').slice(0, 4000)
        };
        state.phase = 'available'; state.progress = 0; state.checkedAt = new Date().toISOString(); state.error = '';
      } catch (error) {
        const code = String(error?.message || 'update-feed-error');
        checking = null;
        return fail(code.startsWith('update-feed-') ? code : 'update-feed-unreachable');
      }
      // Publish the settled check (also when automatic downloads are off). Clear
      // the in-flight flag before emitting so the Settings actions are enabled.
      checking = null;
      emit();
      return snapshot();
    });
    return checking;
  }

  async function download() {
    if (safeMode) return fail('safe-mode');
    if (downloading) return downloading;
    if (checking) return snapshot();
    if (!manifest) return fail('update-feed-unavailable');
    const selected = manifest;
    const targetDir = path.join(userData, 'updates');
    const finalFile = path.join(targetDir, selected.file);
    const partFile = finalFile + '.part';
    const aborter = controller = new AbortController();
    const deadline = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    const signal = AbortSignal.any([aborter.signal, deadline]);
    downloading = Promise.resolve().then(async () => {
      state.phase = 'downloading'; state.error = ''; state.progress = 0; emit();
      let output = null;
      try {
        fsModule.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
        const { response } = await fetchFollowing(fetchImpl, selected.url, {
          cache: 'no-store', redirect: 'manual', signal,
          headers: { Accept: 'application/octet-stream' }
        }, (url) => allowedArtifactUrl(url, options));
        signal.throwIfAborted();
        if (!response?.ok) throw Error('update-feed-http');
        // Chunked/streaming responses can omit Content-Length. The signed size and hash
        // are still enforced below; a present but invalid or disagreeing header is refused.
        const declared = response.headers?.get?.('content-length');
        if (declared != null && (!/^\d+$/.test(declared) || Number(declared) !== selected.size)) throw Error('update-feed-size');
        try { fsModule.rmSync(partFile, { force: true }); } catch {}
        output = await fsModule.promises.open(partFile, 'w', 0o600);
        const hash = cryptoModule.createHash('sha256');
        let total = 0;
        if (response.body && typeof response.body[Symbol.asyncIterator] === 'function') {
          for await (const chunk of response.body) {
            signal.throwIfAborted();
            const buffer = Buffer.from(chunk);
            total += buffer.length;
            if (total > selected.size) throw Error('update-feed-size');
            hash.update(buffer);
            await output.write(buffer);
            const progress = Math.min(99, Math.round(total / selected.size * 100));
            if (progress !== state.progress) { state.progress = progress; emit(); }
          }
        } else {
          const buffer = Buffer.from(await response.arrayBuffer());
          total = buffer.length;
          if (total > selected.size) throw Error('update-feed-size');
          hash.update(buffer); await output.write(buffer);
        }
        await output.sync(); await output.close(); output = null;
        signal.throwIfAborted();
        if (total !== selected.size) throw Error('update-feed-size');
        if (hash.digest('hex').toLowerCase() !== String(selected.sha256).toLowerCase()) throw Error('update-feed-hash');
        try { fsModule.rmSync(finalFile, { force: true }); } catch {}
        fsModule.renameSync(partFile, finalFile);
        staged = Object.freeze({ file: finalFile, version: selected.version, size: selected.size, sha256: selected.sha256 });
        state.phase = 'ready'; state.progress = 100; state.error = ''; emit(); return snapshot();
      } catch (error) {
        try { await output?.close(); } catch {}
        output = null;
        try { fsModule.rmSync(partFile, { force: true }); } catch {}
        const code = String(error?.message || 'update-feed-error');
        if (aborter.signal.aborted) return fail('update-feed-cancelled');
        if (deadline.aborted) return fail('update-feed-download');
        return fail(code.startsWith('update-feed-') ? code : 'update-feed-download');
      } finally { controller = null; downloading = null; }
    });
    return downloading;
  }

  function cancel() {
    try { controller?.abort(); } catch {}
    return snapshot();
  }

  async function verifiedInstaller() {
    const candidate = staged;
    if (!candidate || checking || downloading || state.phase !== 'ready') return null;
    try {
      const stat = fsModule.statSync(candidate.file);
      if (!stat.isFile() || stat.size !== candidate.size) return null;
      const digest = await sha256File(candidate.file);
      if (digest.toLowerCase() !== String(candidate.sha256).toLowerCase()) return null;
      return staged === candidate && !checking && !downloading && state.phase === 'ready' ? candidate : null;
    } catch { return null; }
  }

  return {
    state: snapshot, check, download, cancel, verifiedInstaller,
    configure: () => { state.feed = feed(); return snapshot(); }
  };
}

module.exports = {
  createUpdateService, allowedFeedUrl,
  DEFAULT_FEED_URL};

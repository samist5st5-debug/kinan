'use strict';
// Diagnostic bundle for support and crash reports. It is one JSON document, not a
// ZIP, and it is built from an allowlist: no vault, cookies, history URLs, task
// contents, accounts or form values. Local user names are removed from paths.
const fs = require('node:fs');
const os = require('node:os');

const MAX_LOG_BYTES = 512 * 1024;
const MAX_LOG_LINES = 250;
const SENSITIVE = /^(?:password|passwd|pwd|secret|token|access[-_]?token|refresh[-_]?token|authorization|cookie|set-cookie|api[-_]?key|private[-_]?key|card[-_]?number|cvv|passport[-_]?number|data)$/i;

// The file name alone, whichever separator the path uses: path.basename follows the
// platform running the code, and a Windows path read on another platform keeps its folders.
function baseName(value) {
  return String(value).split(/[\\/]/).pop() || '';
}
function scrubText(value, { home = os.homedir(), userData = '' } = {}) {
  let text = String(value ?? '');
  // Local file URLs can expose document names and network share paths.
  text = text.replace(/\bfile:\/\/[^\s"'<>]+/gi, '[file]');
  for (const [target, replacement] of [[userData, '<userData>'], [home, '<home>']]) {
    if (!target) continue;
    for (const form of [target, target.replace(/\\/g, '/'), target.replace(/\//g, '\\')]) {
      if (form) text = text.split(form).join(replacement);
    }
  }
  // A path can name a different account (an error from another tool, a stack
  // frame from a helper process). Keep the shape but not the account name.
  text = text.replace(/\b[A-Za-z]:\\Users\\[^\\\s"'<>]+/g, '<home>')
    .replace(/\b[A-Za-z]:\/Users\/[^/\s"'<>]+/g, '<home>');
  // Older logs may contain an entire header, including additional cookie values.
  text = text.replace(/\b(authorization|cookie|set-cookie)[ \t]*:[^\r\n]*/gi, '$1: [redacted]')
    .replace(/\bBearer\s+[^\s,"']+/gi, 'Bearer [redacted]')
    .replace(/\b(password|passwd|pwd|secret|token|access[-_]?token|refresh[-_]?token|api[-_]?key|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]');
  // The path and fragment can contain account IDs or credentials as well as the query.
  text = text.replace(/https?:\/\/[^\s"'<>]+/gi, (raw) => {
    try {
      const url = new URL(raw);
      return url.origin;
    } catch { return '[url]'; }
  });
  // Run after URL redaction so a drive-like component inside an HTTP URL cannot interrupt it.
  // Additional local paths in support copies may carry private names even in the final segment.
  // Quoted paths can contain spaces. For unquoted paths, only match unambiguous path tokens.
  const markerForPath = (raw) => raw.startsWith('\\\\') ? '<unc>' : raw.startsWith('/') ? '<home>' : '<path>';
  text = text
    .replace(/(["'])((?:[A-Za-z]:[\\/]|\\\\|\/(?:home|Users|root)\/)[^\r\n"'<>]*)\1/g,
      (_match, quote, raw) => quote + markerForPath(raw) + quote)
    .replace(/\\\\[^\\\s"'<>]+\\[^\\\s"'<>]+(?:\\[^\s"'<>]*)?/g, '<unc>')
    .replace(/\b[A-Za-z]:[\\/][^\s"'<>]*/g, '<path>')
    .replace(/(?<![\w.:/])\/(?:home|Users|root)\/[^\s"'<>]+/g, '<home>');
  return text.slice(0, 2000);
}

function scrubValue(value, options) {
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, options));
  if (!value || typeof value !== 'object') return typeof value === 'string' ? scrubText(value, options) : value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE.test(key)) out[key] = '[redacted]';
    else out[key] = scrubValue(item, options);
  }
  return out;
}

function tail(file, maxBytes = MAX_LOG_BYTES) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size === 0) return [];
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buffer, 0, length, start); } finally { fs.closeSync(fd); }
    let text = buffer.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1); // the first line may be cut
    return text.split(/\r?\n/).filter(Boolean).map((line) => {
      try {
        const entry = JSON.parse(line);
        return entry && typeof entry === 'object' ? entry : { kind: 'log', message: String(line) };
      } catch { return { kind: 'log', message: String(line) }; }
    });
  } catch { return []; }
}

function readLogTail(files, options = {}) {
  const lines = [];
  for (const file of files.filter(Boolean)) lines.push(...tail(file, options.maxBytes));
  return lines.slice(-(options.maxLines || MAX_LOG_LINES));
}

function countKinds(entries) {
  const counts = {};
  for (const entry of entries) {
    const kind = String(entry?.kind || 'log').slice(0, 80);
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return counts;
}

function safeServiceList(services) {
  return (Array.isArray(services) ? services : []).slice(0, 100).map((service) => ({
    id: String(service?.id || '').slice(0, 120),
    category: String(service?.category || '').slice(0, 40),
    scope: String(service?.scope || '').slice(0, 20),
    enabled: service?.enabled !== false,
    state: String(service?.state || 'unknown').slice(0, 30)
  }));
}

// input is assembled by diagnostics-ipc.js from allowlisted values only.
function buildDiagnostics(input, options = {}) {
  const { home = os.homedir(), userData = '' } = options;
  const bundle = {
    schemaVersion: 1,
    generatedAt: new Date(input.generatedAt || Date.now()).toISOString(),
    app: {
      name: 'KINAN Browser',
      version: String(input.app?.version || ''),
      packaged: !!input.app?.packaged,
      channel: String(input.app?.channel || 'stable')
    },
    runtime: {
      platform: String(input.runtime?.platform || process.platform),
      arch: String(input.runtime?.arch || process.arch),
      osRelease: String(input.runtime?.osRelease || os.release()),
      electron: String(input.runtime?.electron || process.versions.electron || ''),
      chrome: String(input.runtime?.chrome || process.versions.chrome || ''),
      node: String(input.runtime?.node || process.versions.node || ''),
      v8: String(input.runtime?.v8 || process.versions.v8 || ''),
      logicalProcessors: Number(input.runtime?.logicalProcessors || os.cpus().length),
      totalMemoryMB: Math.round((input.runtime?.totalMemory || os.totalmem()) / 1048576),
      processMemoryMB: Math.max(0, Math.round(Number(input.runtime?.processMemoryMB) || 0)),
      processCount: Math.max(0, Math.round(Number(input.runtime?.processCount) || 0)),
      gpu: input.runtime?.gpu && typeof input.runtime.gpu === 'object' ? input.runtime.gpu : null
    },
    profile: {
      status: String(input.profile?.status || 'unknown'),
      safeMode: !!input.profile?.safeMode,
      recovered: !!input.profile?.recovered,
      path: input.profile?.path ? '<userData>/' + baseName(input.profile.path) : '',
      upgradeSnapshot: input.profile?.upgradeSnapshot || null
    },
    services: safeServiceList(input.services),
    logs: {
      path: input.logs?.path ? '<userData>/logs/' + baseName(input.logs.path) : '',
      entries: (Array.isArray(input.logs?.entries) ? input.logs.entries : []).slice(-MAX_LOG_LINES).map((entry) => ({
        at: String(entry?.at || '').slice(0, 40),
        kind: String(entry?.kind || 'log').slice(0, 80),
        message: String(entry?.message || '').slice(0, 600),
        ...(Number.isSafeInteger(entry?.repeatedBefore) ? { repeatedBefore: entry.repeatedBefore } : {})
      })),
      counts: countKinds(input.logs?.entries || [])
    },
    settings: input.settings && typeof input.settings === 'object' ? input.settings : {},
    flags: (Array.isArray(input.flags) ? input.flags : []).slice(0, 40).map((flag) => String(flag).slice(0, 200)),
    windows: {
      count: Math.max(0, Math.round(Number(input.windows?.count) || 0)),
      tabs: Math.max(0, Math.round(Number(input.windows?.tabs) || 0)),
      privateWindows: Math.max(0, Math.round(Number(input.windows?.privateWindows) || 0))
    }
  };
  return scrubValue(bundle, { home, userData });
}

module.exports = {
  buildDiagnostics, readLogTail, countKinds, scrubText, MAX_LOG_LINES
};

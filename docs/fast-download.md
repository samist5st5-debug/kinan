# KINAN fast downloads

## Browser integration

`downloads-controller.js` replaces eligible Chromium transfers with a compatible
item adapter from `electron/fast-download/browser.js`. The existing download
records, controls, Defender handling (download-safety.js), internet mark, executable confirmation,
sanitized filenames and destination questions remain in use. The default-on
`uiPreferences.fastDownloadEnabled` switch is in Settings > Downloads and the
command bar. Turning it off sends new transfers through Chromium.

Eligibility requires a recent response from the same contents and network
session, HTTP(S), GET, identity encoding and a known size of at least 4 MiB.
Private downloads retain Chromium's path and write no fast-download manifest.
Destination and safety questions are settled before fast transfers start.

The adapter queues three active files. A shared limiter permits twelve requests
in total and four per host, including capability probes and fallback streams.
Progress updates are throttled, and both download panels show segment progress,
speed, connection count and remaining time in Arabic or English.

## Dynamic segmentation

A job plans no more parts than the host lets it open (the limiter's per-host cap,
four in the browser) and runs one connection per part. A connection that finishes
its part takes over the end of the part that will take longest (bytes left divided
by that request's measured speed), cut so both finish together by their speeds;
unknown speeds split in half, each piece keeps at least `stealMinBytes` (64 KiB),
at most `maxSegments` (64) parts, finished neighbours are merged before that. A
request whose part was shortened keeps only its own bytes and closes. A ramp-up
(`initialConnections`, `rampIntervalMs`) exists but is off by default: on a
per-connection-throttled origin starting with 2 and growing was slower (3649 ms vs
3262 ms for 64 MiB). Measurements: `scripts/fast-download-speed-benchmark.js`
(`npm run bench:download-speed`).

The finished temp file gets the caller's `beforeRename` step (KINAN: the Mark of
the Web) before it is renamed onto its final name.

## Storage and recovery

Each job writes one `<dest>.kinanpart` file at segment offsets. Transient errors
retry from committed offsets, up to five attempts per segment, with exponential
backoff and jitter capped at 30 seconds; Retry-After is capped at 60 seconds.
Permanent errors fail immediately. Exhausted transient failures retain the temp
file. A non-ranged fallback restarts its stream when retrying.

Periodic `<dest>.kinanpart.json` checkpoints contain the URL, destination, total,
strong ETag and committed segment offsets. The data file is fsynced before the
manifest is atomically published. No credential headers are serialized. Resume
validates the manifest, temporary file, server size and ETag before writing.
Restored browser jobs use the original persistent network session and wait for
the user's Resume action. There is no durable resume without a strong validator.

Pause retains bytes. Quit checkpoints resumable jobs before closing handles.
Cancel removes owned temporary files and manifests. A completed file is fsynced
and size checked before publication. Windows operations support long paths,
retry busy renames, check disk space and reserve file length; partial disk writes
are handled correctly. Existing partial files reserve their destination name.

The fast-media catalog selects direct HTTP MP4/WebM files per tab. Manifests,
stream pieces, byte-window query URLs and sources marked encrypted are excluded.
No new HLS, DASH, key handling or DRM functionality is introduced. A MIME type
alone cannot establish whether a file is encrypted.

## Verification

`npm run check` includes the original 18 engine cases and the retry, segment,
browser adapter, DOM, restart, queue, Windows and direct-media test files.

- `scripts/fast-download-browser-runtime.js`: real Electron takeover, disk
  checkpoints, controller recreation in the original session, exact-byte resume,
  direct-video Save As and cancellation without an orphaned record.
- `scripts/fast-download-benchmark-runtime.js`: real Chromium DownloadItem versus
  Electron-network fast download against a throttled loopback origin.

Windows loopback measurement after the per-host cap, 32 MiB: Chromium 8250 ms
(3.88 MiB/s), fast 1968 ms (16.26 MiB/s). Both outputs match the source SHA-256:
`a46d0521bb346c055ec6e533a0ef30ef5cfeb24cb6c6e6b00dc6f92e8cf81f37`.
This is a controlled local fixture, not a claim about Internet throughput.

Not verified: live authenticated sites, actual antivirus file locks, a physically
full disk, packaged application upgrade, and an installer build. File locks and
disk exhaustion are covered by targeted failure tests instead.

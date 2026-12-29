# B-sh7 | Report 31 acceptance checkpoint

Scope: default main.js producers and the two local window loads. Base 5a67573f, local loads ec369d88, main process 0e0598c2. This checkpoint supersedes the pending main.js producer review in [integrated acceptance](audit-integrated-acceptance.md). The scoped sample and focused QA criteria passed.

| Classification | Evidence and disposition |
| --- | --- |
| Secured, useful errors | ec369d88 retains Hark and shell labels, cancellation, restore cleanup and timeout. 0e0598c2 keeps operation and recognized errno or UNKNOWN for crash, recovery, startup, session-end phase, notices, preferences, language pack, service and exit failures. The uncaught stderr line uses the same code. No raw exception or stack is needed for these messages. |
| Secured, excess detail removed | Media keeps validated code 1–4 and decoder mode. Only the decode guard receives the message. No hostname lookup. Child exits keep Electron type, reason and exit code without process name. Widevine keeps ready, unavailable, timeout or COMPONENT_FAILED without status object or exception text. |
| Intentional status and measurements | startup/timing.js reports named elapsed steps. main-stall rounds latency. GPU and decoder guards report threshold transitions. Quit jobs emit fixed job labels. The refreshed shortcut count is numeric. Freebuff previously traced launch-queue and service-lifecycle to controlled diagnostics. |
| Intentional noise controls | Expected Chromium rejections and clean child exits are skipped. EPIPE remains silent. The media cap is 50. error-log.js counts duplicate messages within one minute and reports repeats after the interval. Preserve the first useful event and recovery prompt. |
| Outside this change | PDF editor separately tested at 834cc8ef (scripts/pdf-editor-error-log-qa.js), evidence supplied by coordinator, not merged here. Print and downloads unchanged, including print callbacks in main.js. Prior acceptance records cover print layout, printer preferences, routing/save and generated failure pages. |
| Outside the sampled producers | Optional stall-trace captures scheduling sites and events when enabled. log-filter retains a host for certain navigation warnings. Other direct message candidates include page-actions.js (6), site-apps.js (1), view-layout.js (1), vpn/browser-vpn.js (3), vpn/cloudflare-warp.js (2), vpn/vpn-service.js (2). These source matches do not establish private content. No blanket guarantee for the console forwarder, UI or third-party output. |
| Confirmed blocker | None for the specified default producer samples. No claim of a product-wide elimination of raw logs. |

## Evidence for reuse

The prior audit-console-inventory.js snapshot in integrated acceptance counted 132 sites in 395 modules. It classified 55 coded, 6 fixed, 3 operational, 3 forwarded, 11 derived and 54 raw candidates. These are historical counts before subsequent repairs. The scan excludes dynamic aliases, non-console sinks, HTML and generated or vendored bundles.

- ec369d88 carried forward: hark-load-warning-qa and window-initial-shell-qa passed with mocked panel, popup, frame, cancellation, Windows failure, cleanup, synchronous throw, rejection and deadline. No rerun.
- 0e0598c2 passed page-media-error-qa (exact tuple and unchanged decode input), uncaught-recovery-qa (ENOENT in log and stderr, one recovery), widevine-qa (exact ready and failure messages), error-log-qa (repeat counts, rotation and retry), persist-background-qa (session-end and save behavior), and node --check electron/main.js. Temporary synthetic log and profile fixtures were confined to this worktree.
- Additional in-memory Node VM sample passed against 0e0598c2. The real rejection handler emitted unhandled-rejection / UNKNOWN and ignored an expected Chromium rejection. The child handler emitted GPU / crashed / 1. Ten extracted logging expressions at main.js lines 175, 366, 815, 1324, 1390, 1419, 1421, 1495, 1502 and 1863 each emitted only their operation label and EACCES. These checks exercise output, not live services.
- No user logs, personal profile, clipboard, external service, installed app or installer were used. Reuse these results for unchanged paths. Revisit a sample when its producer, filtering or recovery behavior changes.

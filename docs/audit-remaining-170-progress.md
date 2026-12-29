# Remaining 31-item KINAN audit

Base: execution branch `hark/audit-fixes-170` at `6e38ccd`. This continuation branch was created from that snapshot, separately from `hark/audit-partials-170` and the active floating/browser popup work. It changes neither `main` nor those branches.

The previous execution conversation reported 1 fully validated, 21 partial or awaiting acceptance, and 9 untouched on the base. Its response did not identify those items individually. The table records work verified here, not an inferred replacement count for all 31.

| Item | Source status | Native or product follow-up |
|---|---|---|
| B-م5 | Removed the obsolete tab-search drawer and its dead events, keeping the live toolbar/command/search surface and its keyboard paths. `node scripts/ux-fixes-qa.js`, `node scripts/shortcuts-map-qa.js`. | Native shell check of opening from toolbar and shortcut. No popup design changes. |
| B-م6 | Removed seven unused exports across page behavior, PDF fonts and startup timing; internal behavior retained. `node scripts/page-behavior-qa.js`, plus syntax checks. | The remaining export inventory is incremental; no broad deletion by name alone. |
| A-6.9 | Base already ships local JPX/JBIG2 decoders and scanner wiring; do not replace a working configuration just to generate a new change. | Run bundled valid scan fixtures in native Windows PDF editor; owner to test. |
| B-م1 / A-1.8 | Removed the unused shell routes for duplicate native printing and the obsolete per-file media batch. The native shortcut and single ZIP path stay. Focused print, media, and IPC contracts pass (364 methods). | `quick-peek-state` is still used by native QA; keep it until its verification is replaced. Verify reader state/events before removing the remaining candidate. |
| A-5.10 | Closed for the owned-child readiness and exit scope at `d17ce7fc`: the probe verifies the exact established socket owner before sending credentials; config cleanup respects owned-process exit. | Native offline Windows WireGuard loopback passed with the exact `16c91cba` tunnel implementation, including authenticated HTTP, clean stop and temp config cleanup. Readiness proof does not authenticate later Chromium connections. |
| B-م7 / A-3.9 | Removed two verified unused Home sports-list CSS rules; current Home sports card is untouched. `node scripts/league-card-qa.js`, `node scripts/home-widgets-qa.js`. | No broad cleanup or design change; visual verification deferred. |
| B-ح4 | Consolidated two picture-editor dictionaries with identical complete AR/EN ordered values; `node scripts/i18n-duplicates-qa.js`. | Other domains remain untouched. |
| B-ح1 / B-ح6 | Regression test keeps one deterministic Settings factory and one shell consumer in load order. `node scripts/settings-boundary-qa.js`. | Native Settings acceptance and gradual structural extraction. |

The full source run on the first continuation batch exposed a pre-existing test harness resolution failure (`./error-log.js`). The periodic-jank test now resolves dependencies from the loaded module's path. Focused performance fixture passes. This does not by itself prove the full check passes.

- B-ت3 / B-ت1: sheet-wide CSS left unchanged. It overlaps the excluded modal/popup styling surface, so no write was made.
- B-ت4: shared the byte-equivalent HTML text escape helper between the network error page and print preview; preserved null, ordinary Unicode and quoted attribute behavior. Print preview QA passes.
- Source gate: corrected legacy selector-based assertions for tab search and rails. The actual live click handler and page-width clamp are now tested rather than merely checking old code text.

## Per-item checkpoint for the next implementer

This is a source-work ledger, not a claim of 31 completed fixes. Do not count existing code twice or label a source fixture as a Windows runtime check. The other branch's historic 1/21/9 figures are not substituted for this checklist.

| ID | Checkpoint and next action |
|---|---|
| A-1.1 | Existing progress: field-identity binding and delayed generation. The suggestions host is still in the site document; a separate browser-owned surface is not implemented. Preserve private and HTTPS behavior. |
| A-1.6 | Product decision: confirm per reveal/copy, or retain a short scoped approval. No permission change. |
| A-1.8 | Remove only confirmed orphan IPC paths. The inventory and contract test are in place; no claim of full surface reduction. |
| A-2.2 | Source clamp keeps the native page and split panes usable next to the sidebar/rail. Behavioral fixture passes; validate in RTL/LTR with Windows zoom. |
| A-3.9 | Two proven unused Home selectors were removed under B-م7. Tab-theme cascade needs a measured case; don't change excluded popup styles. |
| A-5.7 | Network decision: deployment-specific internal DNS for .lan. No deployment, policy, or live route changes. |
| A-5.10 | Accepted on local QA at `d17ce7fc`. Tunnel process, browser VPN, split policy and Windows VPN focused checks passed. Native owned loopback WireGuard passed; no relay or proxy-rule changes, external endpoint, installed profile or changes to host networking. |
| A-6.9 | `node scripts/pdf-jpx-offline-qa.mjs` decodes real pixels using the bundled WASM. The synthetic JBIG2 fixture decodes all 32×32 pixels with the bundled `jbig2.wasm`; both codecs now run in `npm run check`. Headless Linux Electron passed all 18 thumbnail checks including real JPX and JBIG2 pixels on the page and in the thumbnails. Run `npm.cmd run check:pdf-thumbs` plus the visible Windows procedure before marking the item accepted. |
| A-7.4 | Release permission and deployment evidence required. No update manifest or release was republished. |
| A-7.5 | Release permission: signing secret and EVS lifecycle. Do not retrieve, display, or use credentials in source QA. |
| B-و5 | Baseline bound dialog acknowledgment and reply to the owner frame. Native alert/confirm/prompt scenarios await Windows. |
| B-و6 | Baseline tracks the document and specific navigation before replay. Native Stay/Leave scenarios await Windows. |
| B-و7 | Baseline distinguishes timely acknowledgment, late reply and fallback. Native fallback verification awaits Windows. |
| B-م1 | Removed duplicate shell print, legacy multi-file save, and one-shot reader status. Kept live shortcut, ZIP, reader progress, and Quick Peek QA's read route until its native verification can be replaced. |
| B-م5 | Retired the drawer, switched QA from legacy code text to the real live-click path, and retained keyboard and menu coverage. Focused Linux Electron search smoke now passes Arabic and English; Windows acceptance remains open. |
| B-م6 | Seven unused exports removed with implementation kept private. Review other candidates individually rather than mass deletion. |
| B-م7 | Two Home declarations proved unreferenced and removed. The rest of the CSS candidate list is not verified. |
| B-ت1 | No broad cascade or popup cleanup. For the next case, establish an actual before/after computed-style result. |
| B-ت3 | Root-token cleanup in the shared modal/popup sheet deliberately deferred; file unchanged. |
| B-ت4 | Shared an equivalent HTML text escape helper between print and network error. Other duplicates need equivalence checks before consolidation. |
| B-ش1 | Current Git attributes deliberately preserve mixed tracked line endings and exclude binaries. Bulk normalization is a repository decision; not part of these patches. |
| B-ش2 | No blanket !important changes. Tie a change to an independently reproduced computed-style conflict and keep accessibility overrides. |
| B-ش3 | Source theme audit passed for reviewed files with deliberate fixed exceptions. Windows light/dark and contrast acceptance stays separate. |
| B-ش4 | Earlier work split the startup queue and PDF geometry; further refactoring requires responsibility boundaries and equivalent behavior tests. |
| B-ش6 | No indiscriminate formatting or generated file edits. Split specific source statements only where audit/review benefits. |
| B-ش7 | Baseline sanitizes representative diagnostics and masks credentials; preservation/coverage test updated. Remaining log review is incremental. |
| B-ح1 | Added deterministic generator/load-order check for Settings. Further separation of shared state and a Windows Settings smoke remain. |
| B-ح3 | Moved crop validation, quarter-turn placement and rotated page dimensions to the PDF geometry module. Tests cover pixel geometry, cropping and preservation of the image center over four turns. Native open/edit/save acceptance remains. |
| B-ح4 | Folded adjacent picture-editor patches without changing ordered Arabic/English dictionaries. Remaining domains stay incremental. |
| B-ح5 | Baseline splits startup queue; preload contracts now cover the smaller surface (363 methods), with native acceptance distinct. |
| B-ح6 | Shell and preview load-order boundary covered. Retained referenced root entry points; no directory moves solely to improve a count. |

Source-only recovery QA now injects the real sanitized error-code helper into the test context. The full gate was re-run successfully; no native packaging, model activation, live network changes, or merges were authorized or performed.

Source-gate maintenance: the retired tab-search file was removed from the exact legacy HTML-assignment exception list. The dialog audit now verifies single-use approval and the same-document guard instead of an obsolete timestamp variable. Windows UI design remains unchanged.

## Linux source gate

Verified on 16 December 2026: `npm run check` exited 0 for the code at `7899113d8639e835df41b95758295d89d6a3c3dd` on Linux. The headless Electron safe-storage fixture required fresh writable HOME/XDG directories; no Windows-native Electron, installer, signing, live tunnels or online release tests were run. This source gate does not close the individual native or product acceptance items above.

## 16 December continuation: Linux runtime evidence

- A-6.9: `check:pdf-thumbs` passed 18/18 in headless Linux Electron, including nonblank JPX and JBIG2 pixels on the page and in the thumbnail. No production decoder or UI changes. Windows visual acceptance remains open.
- B-و5 / B-و6 / B-و7: the separate Linux headless `check:dialogs` run passed five checks, but timed out while showing the confirmation over a web page and while showing the Leave site box. Both timeouts reproduced on the unchanged branch baseline (`8868da2`), so this batch did not introduce them. Windows behavior is not established; the cases remain open.
- B-ح3: both targeted Linux Electron cases passed: quarter-turn saved correctly and crop persisted in the saved PDF and reopened draft. The exported crop had no visible pixels from the removed half. Windows acceptance remains open.
- B-م5: targeted `check:ux-fixes` cases 2 and 3 passed in Arabic and English. The search case now loads a deterministic local web tab rather than asking a Home-only profile for a web address. The popup UI is unchanged.
- B-م1: separate headless Linux `check:page-print` passed two of seven cases; the same five preview timeouts occurred in the unchanged baseline. This does not establish a regression, successful interactive print preview, or Windows printer-dialog acceptance. No printing was sent to a device.

## 17 December continuation: PDF crop consistency

- B-ح3: the editor preview and PDF composer now use the same crop validator. Previously, a non-finite edge could be interpreted as a 95% crop by the preview while the writer ignored it. The shared rules retain the saved-document behavior and ignore the invalid edge in both paths. Geometry and writer regressions passed, and the two targeted Electron cases on headless Linux verified rotation, saved pixels and crop persistence after reopening. Windows visual acceptance remains open.
- B-ش7: an embedded PDF print copy failed with a descriptive filesystem error that included the full temp path. Its warning now records only the safe system code. The injected write-failure test confirmed the old leakage, verifies safe diagnostics, and checks that the existing native fallback is still requested. This does not close the repository-wide diagnostics audit or native print acceptance.

## 17 December: native Windows smoke results supplied by the owner

Tested source: `fc56fde869b34e9d3df1f0d1838e9a34a8627caf` on `hark/audit-remaining-170`, detached source checkout with a fresh test profile (PowerShell 5.1, Node v24.19.0). Dependency installation completed. No production install or raw local transcript was uploaded. The Windows build was not reported.

| Audit scope | Windows command | Observed result and remaining acceptance |
|---|---|---|
| A-6.9 | `npm.cmd run check:pdf-thumbs` | **PASS, exit 0, 18/18.** Real JPX and JBIG2 pixels displayed in both the page and thumbnail; thumbnail interactions passed in Arabic and English. This records the automated Windows Electron pass; no separate manual observations were provided. |
| B-م5 | `KINAN_UX_ONLY=item2,item3`; `npm.cmd run check:ux-fixes` | **PASS, exit 0.** Cases 2 and 3 passed in Arabic and English. Does not cover independent Windows tests for recently closed tabs, shortcut key dispatch, or narrow-window behavior. |
| B-و5 / B-و6 / B-و7 | `npm.cmd run check:dialogs` | **PARTIAL / exit 1: six passed.** Main-process dialogs, Escape/close, checkbox, cancelled Settings reset, native fallback with no KINAN window, and in-page confirmation overlay passed. The unsaved-navigation Stay/Leave test timed out waiting for the “Leave site?” box. The failure remains open; no claim about later fallback or replay. |
| B-م1 | `npm.cmd run check:print-open` | **PASS, exit 0, 42 checks.** Preview rendered in Arabic light/dark and English light with the test's simulated printer service. The stock Windows print dialog and real-device printing were not tested. |

The transcript begins an isolated source launch after the harness but does not include subsequent manual cases. Widevine startup and intentionally unavailable external-service messages do not override the harness results; DRM and network behavior were not evaluated. The result applies to the exact tested commit, not later edits.

## Source follow-up after the tested Windows commit

- B-ش7: saving a web page handles failed system save-dialog and file-write operations, returns the existing failed status, and logs only a safe system code instead of a personal path. Controller fixtures cover success, cancellation, picker rejection, and write rejection. This source change was not part of the Windows test above.

## 17 December: local integration on the owner's Windows device

Local branch: hark/qa-integration-170. Integrated audit fixes 6e38ccd, partials b2d9ed5, remaining ad6f287, and popup-buttons d20a755e without updating the original local project, main, or a remote branch. Merge: 9c7c579. Production source under test: d110955. Test-only window-sizing robustness: 8e30665.

- Windows Node 24.19.0: the full npm run check passed at d110955. The final harness-only commit passed targeted ESLint and syntax checks. Offline JPX and JBIG2 both verified bundled decoder pixels on Windows.
- Eight Electron commands passed on the integrated production source: floating tabs, floating corners, download open/drag, focused tab search (Arabic and English), PDF thumbnails (18/18), dialogs (including Stay and Leave), print preview (42/42), and popup steadiness. The floating integration scenario passed Arabic and English after waiting for both native and renderer test-window widths.
- Fixed merge-related async reader calls in the floating window, the bare download test fixture's missing PDF helper, and Windows paths in both offline PDF decoder tests. The download harness does not substitute for a manual drag into Windows Explorer.
- There were incidental rejected UI-sender warnings in the passing floating-tabs run; no authorization rule was relaxed. No real tunnel, hardware printer, DRM/signing, or installed release was exercised. No publication was performed.

### Native Windows follow-up: vertical rail, Settings and taskbar thumbnail

- Windows source check on `ff11c9ce` exited 0. The real Electron rail checks passed in Arabic and English, with the display scale confirmed at 100% and 125%; push and reverse passed after isolating Windows occlusion in the test harness (`c37486dc`). The real short-window Settings menu, tab-search shortcut and reopening a recently closed local test tab also passed. Theme contrast passed 20,460 checks over 644 rows. The separate Settings runtime check is still open: the expanded navigation did not scroll far enough to show About KINAN on one Windows run.
- Owner symptom: some KINAN taskbar thumbnails and the hover preview show a plain backdrop instead of the browser. An isolated Windows DWM thumbnail destination reproduced solid `#dac0bb` in 2 of 4 warmed baseline minimizations. The same capture returned a detailed frame after all four restores. Three restores each also rendered correctly in the default, software and no-occlusion configurations via Electron capture; Electron capture does not provide thumbnail evidence while minimized. The DWM probe is not Explorer's taskbar and no claim is made about signed/installed builds.
- A bounded initial shell-paint experiment made the first preview render in three runs, but still left the minimized preview flat in two of the three. Disabling native occlusion, shell throttling or direct composition is not a verified fix. Reverted the experimental source change and kept the existing minimize color policy. Its two source checks and real Electron backing test passed. The thumbnail issue stays open.
- Next: prototype the Windows-native iconic thumbnail and Peek API against a synthetic fixture before changing the app. Supply the latest available frame in memory only, never write page screenshots to disk, and leave private windows and content protection unchanged. Verify two normal windows via actual Explorer taskbar grouping, both minimized and restored, and recheck the original white-flash and hover regressions before accepting the change. Microsoft reference: https://learn.microsoft.com/windows/win32/dwm/dwm-sample-customizethumbnail.

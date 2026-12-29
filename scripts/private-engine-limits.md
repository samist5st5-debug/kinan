# Private session probes on Windows

Electron 45.5.0 (package 45.5.0+wvcus), Chromium 156.0.8078.109.
Run the local Electron executable with scripts/private-session-runtime.js and either
--qa-engine or --qa-phaseout in separate runs. Without flags the usual isolation
suite runs. The phaseout switch is diagnostic only and affects the whole process.

Chrome references: [cookies](https://support.google.com/chrome/answer/95647?hl=en&co=GENIE.Platform%3DDesktop),
[private sessions](https://support.google.com/chrome/answer/95464?hl=en),
[extension opt-in](https://support.google.com/chrome/a/answer/13130396?hl=en).
These are documented baselines. The runtime measurements below are for KINAN.

An unpartitioned Secure SameSite=None fixture cookie was set on localhost and
read from a localhost frame under 127.0.0.1. The server recorded the request
header. The frame reported document.cookie. The normal suite also checks
response Set-Cookie suppression. CDP tests ran with the KINAN exception on
and a new top-level navigation after each change.

| Case | Existing cookie in frame | Sent to server |
| --- | --- | --- |
| Ordinary | yes | yes |
| Private default or revoked | yes | no |
| Private exception | yes | yes |
| Network.setCookieControls enabled | yes | no |
| Network.setCookieControls disabled | yes | yes |
| test-third-party-cookie-phaseout, including ordinary and exception | no | no |

The [session API](https://www.electronjs.org/docs/latest/api/session) in this build
offers no supported per-session third-party policy covering both paths. Require
an engine binding to the private BrowserContext and its network contexts for
cookie policy and top-site exceptions, including renderer restricted cookie
managers, with live invalidation on revoke. Verify partitioned cookies, workers,
and frames separately before replacing the header filter. No global switch or
debugger is installed by the application.

The unpacked MV3 split-mode fixture marks only local test documents. It ran
in ordinary browsing. Its ID was also listed in the temporary session, but
the private document had no marker before or after explicit loading. Electron
rejected that attempt with “Extensions cannot be loaded in a temporary session”.
See [Electron extension support](https://www.electronjs.org/docs/latest/api/extensions).
Chrome allows users to opt in per extension. Supporting that needs an engine
extension service with per-extension incognito authorization, isolated event
routing, and a reviewed storage policy. Do not substitute a persistent partition.
This probe covers one content script, not background access or all extensions.

## Follow-up experiment on the pinned CastLabs runtime

Run scripts/private-session-runtime.js with --qa-frames. This test uses a
spanning MV3 fixture instead of split. Both modes ran in the ordinary document
only. Both explicit temporary loads failed. The extensions object exposed
loadExtension, removeExtension, getExtension and getAllExtensions, with no
incognito grant method. There is no general extension installer in this
checkout. An extension ID in a registry alone does not prove execution.

With Network enabled on both the page and recursively attached iframe targets,
Target.setAutoAttach paused new frames until Network.setCookieControls ran.
The default site isolation settings sufficed. Child-only controls failed.
The combined probe blocked DOM reads and HTTP cookies in new frames, including
a nested localhost / 127.0.0.1 / localhost chain. A nested document.cookie
write did not reach the jar. First-party access and ordinary tabs still worked.
The test explicitly synchronizes the pilot policy with the site switch on one
test tab. After opt-out one existing frame retained access. New frames and
a subsequent navigation were blocked. Never force-reload real forms to hide
this gap. This is an experimental debugging protocol, sensitive to attachment
lifetime, with Network events in the parent process. It is unsuitable as a
security boundary. No debugger or global flag was added to shipping code.

Chrome 159.0.8154.110 headless on Windows, fresh temporary profiles:
--incognito dump-dom and a disposable Target.createBrowserContext both
allowed the synthetic localhost cookie under 127.0.0.1. The latter also
allowed it under a locally mapped outer.test. With Fetch.fulfillRequest
serving synthetic HTTPS outer.test and inner.test and Network.setCookie
seeding a Secure SameSite=None cookie, both contexts exposed the cookie
through document.cookie. This differs from the documented default. Headless
automation did not validate interactive Chrome policies. Repeat in a disposable
headed Chrome profile with the actual private-window setting verified before
certifying parity. Do not weaken KINAN based on those observations.

### Engineering path and estimates

1. Confirm a vendor-supported custom build or upstream binding with
   [CastLabs](https://github.com/castlabs/electron-releases) for the pinned
   v45.5.0+wvcus line. Verify CDM registration and eligibility for EVS/VMP
   signing via scripts/vmp-sign.js before selecting a fork. Vendor lead time
   unknown. Stock Electron is not a verified replacement.
2. On an isolated Windows build worker provision depot_tools, Electron build
   tools, matching VS C++ workload and SDK, GN/Ninja, 64 GB RAM and roughly
   500 GB free SSD as planning targets. gn, autoninja, gclient and cl were
   absent from the current shell PATH. Allow 2–5 engineer-days for setup.
3. Bind Session to its own network::mojom::CookieManager, configure
   BlockThirdPartyCookies and per-top-site COOKIES content settings at
   context creation and on network service restart. Verify exact APIs on
   the vendor branch. Invalidate renderer cookie caches on revocation in all
   live frames and workers. Test CHIPS, Storage Access, redirects, service
   workers and rapid reopen. Estimate 2–4 engineer-weeks including tests.
4. Add default-deny incognito grants in the extension browser client and
   permission checks for frame injection, event routing and workers, with
   explicit grant/revoke UI, split/spanning and not_allowed fixtures.
   Estimate 4–8 engineer-weeks for a limited supported extension set after
   vendor access. Full Chrome extension compatibility is outside this estimate.
5. Budget another 1–2 weeks for integration, startup, DevTools, PDF, sandbox,
   signed Widevine playback and privacy regression gates. Rebase and rerun
   on every security update. Reserve 2–5 engineer-days per routine engine
   update, more for API changes. Estimates exclude vendor review and licensing.
   The Widevine QA script passed locally, not a licensed playback test.

## Production-path reload check (Windows, base 59c23320)

Run scripts/private-session-runtime.js with --qa-cookie-reload only. Add
--require-dom-block to make the known gap an exit-code failure. This path
uses neither a debugger nor a process-wide cookie flag. A static HTTP fixture
on 127.0.0.1 embeds localhost. Its response script reports document.cookie
and the request headers observed by the fixture. Values are synthetic.

Chrome [documents](https://support.google.com/chrome/answer/95647?co=GENIE.Platform%3DDesktop&hl=en)
a reload on dialog close. This is a reference, not an observed interactive
Chrome run. KINAN kept a pending input through closing the site controls.
The test cleared it before using the toolbar reload button and waited for a
new document at the same URL, including a newly created child frame.

| Private condition | HTTP Cookie | Frame DOM |
| --- | --- | --- |
| Initial | empty | third=private |
| Allowed, reloaded | third=private | third=private and thirdwrite=abc |
| Revoked, reloaded | empty | third=private and thirdwrite=abc |

The initial HTTP Set-Cookie was blocked. The ordinary window retained its
own third=normal. Direct first-party access in private still worked. Explicit
denial of storage-access and top-level-storage-access in an isolated test
wrapper produced zero such permission checks/requests and the same result.
These callbacks do not mediate ordinary document.cookie reads here.

Reload alone cannot close the gap. The pinned runtime lacks public Session
bindings for Chromium's [CookieManager](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/services/network/public/mojom/cookie_manager.mojom)
BlockThirdPartyCookies and SetContentSettings per private network context.
A vendor implementation must propagate top-site exceptions to restricted
cookie managers and enforce revocation on newly loaded frames. Re-run the
strict check before considering a reload UX. No automatic reload was added.

## 2026-12-22 review against main cf32944a

The latest main was fast-forward integrated only into the isolated candidate. The native gate `--qa-cookie-reload --require-dom-block` still failed: initial and revoked HTTP Cookie headers were empty, but frame document.cookie still exposed the synthetic cookie on fresh reload. No security promise is made for DOM blocking. The network filter remains in place. The current Electron Session API does not supply the necessary per-context cookie policy; CastLabs ECS commercial certification for custom engines is distinct from ordinary EVS signing. Relevant references: https://www.electronjs.org/docs/latest/api/session and https://castlabs.com/security/widevine-certification/. A vendor-supported integration must be verified before using a custom native build in a production release.

Private ad blocker: the ordinary profile previously denied the global and site switches from private windows. The new candidate keeps the enabled choice and exception list under the shared ephemeral network session and drops them on last private close. It uses the existing blocking engine without changing ordinary settings, including when ordinary blocking is off. The cookie-list setting stays global/read-only in private and is not the native cross-site cookie policy. Windows hidden local-fixture checks passed real blocked/allowed requests, both toggles, site exceptions, ordinary independence, shared private state and reset on last close, and the built-in panel suite. Private profile contract (351 window channels) passed; no real credential, site, VPN, or streaming request was used. Sponsor-block external data lookup and subtitle/price-watch persistent settings still need explicit privacy decisions; they are not covered by this change. No source files or browsing data were sent to vendors.

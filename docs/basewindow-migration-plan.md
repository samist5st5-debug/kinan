# BaseWindow migration — assessment (2026-12-05, no code changed)

## Where KINAN is today
- Already on **WebContentsView** everywhere; no `BrowserView` left. The main window (`electron/window-controller.js`)
  is a frameless `BrowserWindow` whose `contentView` holds: the shell `ui` WebContentsView (preload.js), every tab's
  WebContentsView (`tabs-controller.js`), Hark panel + card frame (`hark-controller.js`), Quick Peek, print preview views.
  `view-layout.js` restacks them with `contentView.addChildView`.
- The BrowserWindow's own webContents is never used: `win.webContents` is redefined (`Object.defineProperty`) to return
  `ui.webContents`. The real one still loads a blank renderer (~6 MB, RAM audit 2026-11-29).

## What migrating the main window to `BaseWindow` changes
- `new BrowserWindow({...webPreferences})` → `new BaseWindow({...})` (no webPreferences); the `ui` view stays as is.
- `BaseWindow` has **no `webContents`**: keep the same `Object.defineProperty(win,'webContents',…→ui.webContents)` shim,
  or (cleaner, larger) replace the ~109 `win.webContents` uses (context-menus, main, page-actions, window-tabs-ipc,
  page-channels-ipc, view-layout …) with `p.ui.webContents`.
- `BrowserWindow.fromWebContents(...)`, `getAllWindows()`, `getFocusedWindow()` return only BrowserWindows → 6 call sites
  must use `BaseWindow.*` or the `profiles` map. Tests that find the window via `BrowserWindow.getAllWindows()` (all
  `scripts/*-runtime.js`) must change too.
- Gains: one fewer renderer per window (~6 MB each), no hidden page under the shell, clearer ownership.

## Risks
- `ready-to-show` does not exist on BaseWindow; show logic would key off `ui.webContents` `did-finish-load`.
- Windows frameless specifics (`titleBarStyle:'hidden'`, snap layouts, maximized bounds, DPI) behave through the
  BrowserWindow code path today; must be re-tested on Windows.
- Modal/parent windows (print preview, screen-share picker, view-source) take `parent: p.win` — BaseWindow parents are
  supported but need checking.
- Every runtime test locates the shell via `BrowserWindow.getAllWindows()` → wide test churn.
- castlabs Widevine/VMP: no expected impact (per-webContents), but verify.

## Proposed plan (separate branch, owner approval first)
1. Branch `hark/basewindow`: swap the constructor + keep the `webContents` shim (small diff); add a test helper
   `findShell()` used by runtime scripts; fix the 6 `BrowserWindow.*` lookups.
2. Run `npm run check` + all `check:*` runtime suites; RAM measure (expect −6 MB/window).
3. Windows test: startup, maximize/snap/restore, DPI 125/150%, print preview, screen share picker, DRM.
4. Only then, optionally, remove the shim in small follow-ups.
Popups/auxiliary windows (capture pin, icon-decoder, price windows) load their own page and stay BrowserWindow.

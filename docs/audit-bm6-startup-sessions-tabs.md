# B-م6 | Electron startup, sessions and tab management

At 2433bd1d, all 43 CommonJS exports in the 17 modules below have consumers.
Keep all of them. This inventory covers only the listed modules. It leaves
the wider audit open. Paths are relative to electron/ unless noted.

| Module | Exports and evidence for retention |
| --- | --- |
| startup/launch-queue | main.js calls createLaunchQueue directly on the require result. |
| startup/timing | main.js destructures createStartupTiming and watchFirstStartupPage. scripts/startup-timing-qa.js uses MAX_RUNS to test log rotation. |
| launch-targets | main.js calls LAUNCH.launchTargets. tabs-controller and window-controller destructure isFileURL. scripts/launch-targets-qa.js calls fileTarget directly. |
| service-lifecycle | main.js calls createServiceManager. hark-service imports createResourceScope and scripts/service-lifecycle-qa.js exercises disposal. |
| profile-store | main.js calls loadProfileStore, saveProfileStore and saveProfileStoreAsync during load, immediate save and background save. |
| saved-sessions | SAVED_SESSIONS exposes siteFields, restorePlan, tabsToSave, normalizeSessions, snapshot, summary, add, rename, replace, remove and cleanName to callers across main, window-controller, sessions-notes-ipc and canvas-ipc. window-controller reads MAX_TABS. scripts/saved-sessions-qa.js checks S.MAX_SESSIONS and S.MAX_TABS. |
| session-fetch | main.js calls createSessionFetch with injected network and credential providers. scripts/sites-load-qa.js calls validStatus at status boundaries. |
| sessions-notes-ipc | main.js injects handlers and store access into registerSessionsNotesIpc and takes sessionUrlAllowed from its result. |
| vault/login-session-store | main.js calls createLoginSessionStore for default and account sessions. |
| tab-groups | tabs-controller calls arrange as arrangeGroups. window-tabs-ipc calls join as joinGroup. |
| tab-order | window-tabs-ipc uses reorderTabs for ordinary tab moves outside site groups. |
| tab-sleep | TAB_SLEEP members CHOICES, normalizeMinutes, normalizeHosts, neverSleeps, candidates and UNSAVED_INPUT_CHECK are read across app-preferences-ipc, main and reader-sleep-controller. |
| tabs-controller | main.js calls createTabsController and destructures newTab, navigate and closeTab among other injected operations. |
| window-controller | main.js calls createWindowController and takes createWindow and the aliased disposeEvents callback. |
| reader-sleep-controller | main.js calls createReaderSleepController and takes scheduleReaderCheck and reader operations. |
| account-tabs-ipc | main.js calls registerAccountTabsIpc with store access and tab actions. |
| window-tabs-ipc | main.js calls registerWindowTabsIpc and takes moveToWindow from its result. |

## Verification

Node 24.19.0 syntax checks passed for the 17 modules and main.js.
The following scripts under scripts/ passed (append -qa.js to each name).

- launch-queue, launch-targets, startup-order, startup-timing, service-lifecycle
- saved-sessions, session-restore-active, sessions-notes-ipc, sites-load
- tab-group, tab-sleep, tab-sleep-never, tab-sleep-split, account-tabs-ipc, window-tabs-ipc, browser-management

startup-order and browser-management initially lacked @ghostery/adblocker and
linkedom respectively. Both passed with NODE_PATH pointing to the integration
worktree's existing node_modules for those two processes. No installation.

No runtime changes or GUI tests. For a coordinated live check, launch with
a queued URL, save and reopen a grouped session, verify active tab and order,
move a tab between windows, then suspend and wake an eligible background tab.

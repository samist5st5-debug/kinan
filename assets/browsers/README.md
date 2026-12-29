# Browser marks (setup import step)

Small, simplified marks drawn for KINAN so the import step can tell the source browsers apart
(`ui/first-run.js`, step «جيب أغراضك معك»). They are not copies of the official logo files.
The names and logos of Chrome, Chromium, Edge, Firefox, Brave, Opera, Opera GX and Vivaldi are trademarks of
their owners and are used here only to name the browser the bookmarks come from.

On Windows the step shows the browser's own icon read from its installed executable
(`browser-import-sources`, `app.getFileIcon`); these marks are the fallback when that icon is missing.
One file per `browser` id from `electron/browser-import.js`.

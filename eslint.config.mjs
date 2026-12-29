// Flat ESLint config for KINAN Browser.
//
// The renderer is not bundled: ui/index.html loads ~22 classic <script> files that
// all share one global scope. A name defined in ui/app.js is used in ui/app-toolbar.js,
// so `no-undef` cannot be checked per file without producing thousands of false
// positives. `no-undef` is therefore enforced for electron/** (real CommonJS modules)
// and turned off for ui/**, where the rules that do catch real bugs (duplicate keys,
// duplicate args, unreachable code, self-assignment, ...) stay on.

const nodeGlobals = {
  require: 'readonly', module: 'writable', exports: 'writable', process: 'readonly', console: 'readonly',
  __dirname: 'readonly', __filename: 'readonly', Buffer: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  setImmediate: 'readonly', clearImmediate: 'readonly',
  structuredClone: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
  TextEncoder: 'readonly', TextDecoder: 'readonly', AbortController: 'readonly', AbortSignal: 'readonly',
  fetch: 'readonly', WeakRef: 'readonly', FinalizationRegistry: 'readonly', queueMicrotask: 'readonly',
  performance: 'readonly', crypto: 'readonly', atob: 'readonly', btoa: 'readonly',
  ReadableStream: 'readonly', WritableStream: 'readonly', TransformStream: 'readonly'
};

const browserGlobals = {
  document: 'readonly', window: 'readonly', navigator: 'readonly', localStorage: 'readonly',
  sessionStorage: 'readonly', location: 'readonly', history: 'readonly', screen: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly',
  Image: 'readonly', Event: 'readonly', CustomEvent: 'readonly', KeyboardEvent: 'readonly',
  MouseEvent: 'readonly', PointerEvent: 'readonly', DragEvent: 'readonly',
  MutationObserver: 'readonly', IntersectionObserver: 'readonly', ResizeObserver: 'readonly',
  DOMParser: 'readonly', OffscreenCanvas: 'readonly', CSSTransition: 'readonly', XMLHttpRequest: 'readonly', Blob: 'readonly', File: 'readonly',
  FileReader: 'readonly', FormData: 'readonly', Headers: 'readonly', Request: 'readonly', Response: 'readonly',
  HTMLElement: 'readonly', HTMLInputElement: 'readonly', HTMLTextAreaElement: 'readonly',
  HTMLSelectElement: 'readonly', HTMLButtonElement: 'readonly', HTMLAnchorElement: 'readonly',
  HTMLImageElement: 'readonly', HTMLCanvasElement: 'readonly', HTMLDialogElement: 'readonly',
  HTMLVideoElement: 'readonly', HTMLAudioElement: 'readonly', HTMLMediaElement: 'readonly', HTMLIFrameElement: 'readonly', HTMLFrameElement: 'readonly',
  Element: 'readonly', Node: 'readonly', NodeList: 'readonly', Range: 'readonly', Selection: 'readonly',
  getComputedStyle: 'readonly', matchMedia: 'readonly', alert: 'readonly', confirm: 'readonly',
  prompt: 'readonly', Notification: 'readonly', CSS: 'readonly', WebSocket: 'readonly',
  BroadcastChannel: 'readonly', MessageChannel: 'readonly', MessagePort: 'readonly',
  innerWidth: 'readonly', innerHeight: 'readonly', outerWidth: 'readonly', outerHeight: 'readonly',
  devicePixelRatio: 'readonly', scrollX: 'readonly', scrollY: 'readonly', pageXOffset: 'readonly',
  pageYOffset: 'readonly', self: 'readonly', top: 'readonly', parent: 'readonly', frames: 'readonly',
  open: 'readonly', close: 'readonly', focus: 'readonly', blur: 'readonly', print: 'readonly',
  scrollTo: 'readonly', scrollBy: 'readonly', addEventListener: 'readonly', removeEventListener: 'readonly',
  dispatchEvent: 'readonly', postMessage: 'readonly',
  encodeURIComponent: 'readonly', decodeURIComponent: 'readonly'
};

const baseRules = {
  'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_' }],
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-unreachable': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-constant-condition': ['warn', { checkLoops: false }],
  'no-empty': ['warn', { allowEmptyCatch: true }],
  'no-cond-assign': 'error',
  'no-fallthrough': 'warn',
  'no-redeclare': 'warn',
  'no-shadow-restricted-names': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-async-promise-executor': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'no-compare-neg-zero': 'error',
  'no-sparse-arrays': 'warn',
  'no-duplicate-case': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-obj-calls': 'error',
  'no-setter-return': 'error',
  'no-unexpected-multiline': 'error'
};

// innerHTML/outerHTML assignment: refused in new code (built-in no-restricted-syntax, no plugin). Build DOM nodes or
// use textContent instead. The files below already assign it and are excepted; scripts/lint-innerhtml-qa.js keeps
// this list exactly equal to the files that still do, so no new file can join it.
const innerHtmlRule = { 'no-restricted-syntax': ['error', {
  selector: "AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(?:inner|outer)HTML$/]",
  message: 'Do not assign innerHTML/outerHTML in new code: build nodes or use textContent.'
}] };
const innerHtmlLegacy = [
  'electron/floating/floating-bar.js',
  'electron/floating/floating-downloads.js',
  'electron/reader-mode.js',
  'ui/app-autofill.js',
  'ui/app-boot.js',
  'ui/app-commands.js',
  'ui/app-events.js',
  'ui/app-league-customize.js',
  'ui/app-league-drawer.js',
  'ui/app-league.js',
  'ui/app-managers.js',
  'ui/app-panels.js',
  'ui/app-popup-blocked.js',
  'ui/app-price-watch.js',
  'ui/app-snap-layouts.js',
  'ui/app-sticky-notes.js',
  'ui/app-tab-preview.js',
  'ui/app-toolbar.js',
  'ui/app-translate-hint.js',
  'ui/app-video-subtitles.js',
  'ui/app.js',
  'ui/bookmarks-explorer.js',
  'ui/features/addons-launcher.js',
  'ui/features/address-suggest.js',
  'ui/features/bookmark-bar.js',
  'ui/features/capture-popover.js',
  'ui/features/clipboard-panel.js',
  'ui/features/downloads-ui.js',
  'ui/features/history-ui.js',
  'ui/features/note-panel.js',
  'ui/features/prayer-card.js',
  'ui/features/reader-panel.js',
  'ui/features/site-info.js',
  'ui/features/tab-context-menu.js',
  'ui/features/video-skip-popover.js',
  'ui/first-run.js',
  'ui/kinan-experience.js',
  'ui/kinan-hint.js',
  'ui/kinan-icons.js',
  'ui/menu-submenu.js'
];

export default [
  // Vendored third-party code is never linted; it is not ours to reformat.
  { ignores: ['electron/vendor/**', '**/node_modules/**', 'dist/**', 'release/**', 'web-preview/dist/**'] },
  // ui/settings/*.js are the source parts of the generated ui/kinan-experience.js (scripts/build-settings.js), fragments of
  // its one closure: the generated file is linted, the parts would only repeat its findings.
  { ignores: ['ui/settings/**'] },

  // Main process and preloads: real CommonJS modules, `no-undef` is meaningful.
  {
    files: ['electron/**/*.js'],
    ignores: ['electron/floating/floating-bar.js', 'electron/floating/floating-downloads.js', 'electron/floating/floating-history.js', 'electron/floating/floating-tools.js', 'electron/floating/floating-panel.js', 'electron/floating/floating-tabs.js', 'electron/floating/floating-tabcard.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...nodeGlobals, ...browserGlobals }
    },
    rules: { ...baseRules, 'no-undef': 'error', ...innerHtmlRule }
  },

  // Renderer: classic scripts sharing one global scope (see the note at the top).
  {
    files: ['ui/**/*.js', 'electron/floating/floating-bar.js', 'electron/floating/floating-downloads.js', 'electron/floating/floating-history.js', 'electron/floating/floating-tools.js', 'electron/floating/floating-panel.js', 'electron/floating/floating-tabs.js', 'electron/floating/floating-tabcard.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...nodeGlobals, ...browserGlobals }
    },
    // A top-level name in one renderer script is used by the others (one shared scope), so only local names are checked.
    rules: { ...baseRules, 'no-undef': 'off', 'no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', vars: 'local' }], ...innerHtmlRule }
  },

  // Existing innerHTML users (see innerHtmlLegacy above).
  { files: innerHtmlLegacy, rules: { 'no-restricted-syntax': 'off' } },

  // Build/QA scripts run under Node.
  {
    files: ['scripts/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...nodeGlobals, ...browserGlobals }
    },
    rules: { ...baseRules, 'no-undef': 'error' }
  }
];

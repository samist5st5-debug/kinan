# KINAN Design v2 — the one spec every specialist follows

Goal from sami: one professional, calm, consistent look across
the whole browser (shell, tabs, side panels, bars, menus, popovers, dialogs, settings, customize, home). No
useless options, no odd colours, no selection glitches, nothing broken. Arabic is the reference, English its mirror.

## 1. Brightness
`theme` selects `soft` (light), `midnight` (dark) or `system`. Private windows use dark mode.
Menus and dialogs use `--pop-surface`.

## 2. Appearance
`ui/theme-preferences.js` defines the supported options and defaults in `LOOK`.
Use `normalizeLook` for stored choices and `apply` to update the interface.
Saved themes can be imported and exported through `ui/theme-packs.js`.

## 3. Tokens (CSS) — one place: `ui/design-v2.css`, loaded LAST in `ui/index.html`
Existing token names stay (`--surface*`, `--text`, `--muted`, `--accent`, `--accent-text`, `--accent-soft`,
`--on-accent`, `--icon-ink`, `--border*`, `--bar-1/2`, `--danger/--warning/--success`) so nothing else breaks.
New shared tokens (defined in `design-v2.css`, used by everyone):
- Shape: `--r-xs:6px --r-sm:9px --r-md:12px --r-lg:16px --r-xl:20px` scaled by `look.radius`
  (sharp ×0.5, soft ×1, round ×1.35). Flow corner (concave join) `--flow-r: 10px`.
- Elevation: `--elev-1` (hairline + 0 1px 2px), `--elev-2` (popover), `--elev-3` (dialog). No coloured shadows.
- Motion: `--ease-settle: cubic-bezier(.22,1,.36,1)`, `--ease-spring: cubic-bezier(.34,1.32,.5,1)`,
  `--t-fast:120ms --t-med:220ms --t-slow:360ms`. Everything collapses to 0 under `body.kx-reduced-motion` and
  `prefers-reduced-motion`.
- State layers (the only allowed hover/press/selected colours, everywhere):
  hover `color-mix(in oklch, var(--text) 7%, transparent)`, press 11%, selected = `--accent-soft` fill with
  `--accent-text` ink, focus-visible = 2px `--accent` ring offset 2px. No other hover colours, no grey boxes that
  differ per surface, no hard-coded hex.

## 4. Signature language: "Flow" (unique, used consistently)
The selected thing **flows into the surface it controls** with concave corners (`--flow-r`) — like the attached
reference tab.
- Horizontal tabs: the active tab is the same fill as the toolbar row below and joins it with two concave bottom
  corners (pseudo-elements with radial-gradient masks). Inactive tabs: no box, ink only; hover = state layer pill.
- Vertical tabs: the active tab joins the page edge side (inline-end in the list's own side) with concave
  top/bottom corners on that side.
- Settings navigation and the Customize window navigation: the nav column sits on its own background
  (`--surface-2`), the content panel on `--surface`; the selected nav item takes the content panel's fill
  and flows into it with concave corners on the content side. Not a rounded box with a colour.
- Motion signature "settle": one shared indicator per strip/nav glides to the new item (transform, `--ease-spring`,
  `--t-med`) and briefly stretches along the travel axis (scale 1.06 → 1) — then settles. Content of a newly
  opened section fades/slides 6px from the nav side (`--ease-settle`). Popovers "unfold" from their anchor:
  `transform-origin` at the anchor, scale .96→1 + opacity 0→1 + 4px travel away from anchor, `--t-med`;
  close is `--t-fast` reverse. No bouncing loaders, no blur animations.

## 5. One shell for every popover, menu and dialog
- Classes already in the DOM are restyled (do not rename IDs/classes JS relies on). One recipe:
  surface `--surface`, 1px `--border` hairline, `--elev-2`, radius `--r-lg`, padding 6px.
- Menu item: height 34px, radius `--r-sm`, padding-inline 10px, icon 16px slot, gap 10px, shortcut text `--muted`
  at end; separators 1px `--border` with 6px vertical margin; section labels 11.5px `--muted` 600.
- Sizes (exact): menus min 220 / max 320px; small popover 300px; medium popover 360px; dialogs S 420 / M 560 /
  L 760px (lists use L, capped at 92vw/88vh); all heights capped with internal scroll, scrollbar 8px thin
  rounded `--border-strong`.
- Selection everywhere (menus, lists, segmented controls, radio tiles, colour swatches, nav): §3 state layers only.
  Checked item = accent check icon + `--accent-text` label; no filled accent bars of random width.
- Dialog header 52px, title 15px 600, close button 32px; footer actions right-aligned (end), primary = accent fill
  with `--on-accent`, secondary = state-layer button with hairline.

## 6. Customize window sections (by what they change)
Order and groups (ids kept where they exist; `CUSTOM_ALIAS` maps every old id):
1. **الأوضاع / Modes** (`modes`, new): Light / Dark / System tiles, dark tone (when dark is
   possible), reduced motion shortcut.
2. **الألوان / Colors** (`colors`): accent (8 + custom), tint (none/soft/medium).
3. **الخلفية / Wallpaper** (`background`).
4. **الخطوط / Fonts** (`layout`, retitled): family (existing picker), size (`fontScale`), weight (`fontWeight`).
5. **التبويبات / Tabs** (`tabs`): density, corner radius (shape is fixed now).
6. **الأشرطة واللوحة الجانبية / Bars & side panel** (`sidebar`): as today.
7. **الرئيسية / Home** (`home`) and **البطاقات / Cards** (`cardset`): as today.
8. Advanced: **سماتي / My themes** (`studio`) and **إعادة الضبط / Reset** (`reset`).
Every section keeps its «الافتراضي/تراجع».

## 7. Non-negotiables
- Do not rename IDs/classes/functions other code or `scripts/` QA reads unless you update every reader.
- Every new visible string: Arabic + English in `ui/i18n.js` (edit the LAST definition of a key; no duplicates;
  no Latin words in Arabic text).
- Arabic is the reference; English mirrored. Use logical properties (`inset-inline-*`, `margin-inline-*`).
- High contrast mode still wins. Private window: dark.
- Every QA script you make obsolete is updated or deleted together with its entry in `scripts/qa.js`/package.json.
- `node scripts/qa.js` (= `npm run check`) must pass before you hand back.

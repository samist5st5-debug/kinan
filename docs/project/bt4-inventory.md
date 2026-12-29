# B-T4 helper inventory

Run `node --expose-internals scripts/bt4-inventory.cjs` from the root with Node 24 and local Git history. Each TSV row gives match type, both locations (line and zero-based column), disposition and reason. Use --summary for counts. The script uses Node's internal Acorn parser, which may change between releases.

At 53e3ef99 the scan reads 418 tracked JS/CJS/MJS and HTML files under electron, ui, web-preview and windows excluding vendor. It parses inline script tags and records 7,707 named functions including methods and assigned arrows. Each unordered pair appears once. 26,798 match only by case-folded name, 759 only by AST body and 2,104 by both. Body comparison ignores locations and literal spelling. It does not compare signatures, free variables, receivers or observable effects. Anonymous callbacks, code embedded in strings, build/test scripts and differently named rewrites with different syntax are outside this inventory. Unproven rows are screening results, not manual equivalence reviews.

Covered already (removed pairs no longer have two definitions): Find language bdc38704, print/network and bookmark HTML text (123c5519 for bookmarks), account grouping 4f2d2946. Keep floating renderer escaping separate because Node is disabled. Keep translation and main URL handling separate per prior contract review. See docs/audit-integrated-acceptance.md and docs/audit-remaining-170-progress.md.

## Editable selection and page menu separators

Both call sites stay inside createContextMenus. Each passes its own current array. Run `node scripts/bt4-separator-qa.cjs` against the two original closures. S means an object with type 'separator'. All successful calls return undefined.

| Input | Both originals and shared result |
| --- | --- |
| Empty array, [S], [S,S], [A,S] | Unchanged |
| One element null, undefined, false, 0, string 'separator', object with type null or 'Separator' | Original element followed by S |
| [S,A,B] | [S,A,B,S] |
| null, undefined, 'x', frozen [1] | TypeError, unchanged |
| 0, false, empty object | Unchanged |
| Shared calls on [1], [2], first array again | [1,S] and [2,S] with independent objects |

38/38 comparisons passed plus interleaving. Before and after, run node on each of scripts/context-menus-extract-qa.js (25 rows, cancellation, stale picks), scripts/download-actions-qa.js (image actions and direct save), scripts/media-save-qa.js (media choices and DRM). All passed with synthetic inputs. No native window or full gate exercised.

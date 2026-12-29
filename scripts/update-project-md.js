// Regenerates the auto sections of PROJECT.md (version + folder structure).
// Run: node scripts/update-project-md.js
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const file = path.join(root, 'PROJECT.md');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const DESCRIPTIONS = {
  electron: 'العملية الرئيسية: `main.js` ووحدات الخدمات',
  ui: 'واجهة المتصفح (HTML/CSS/JS)',
  scripts: 'اختبارات QA وسكربتات البناء (`qa.js` هو الفحص الشامل)',
  windows: 'المثبّت (`installer.nsh`) والمساعدات بـ C#',
  vendor: 'مكتبات خارجية',
  'web-preview': 'معاينة الواجهة في المتصفح',
  docs: 'التوثيق وملاحظات الإصدارات القديمة',
  assets: 'الأيقونات والصور',
  designs: 'ملفات التصميم',
  '.agents': 'مهارات التصميم للوكلاء',
  '.github': 'سير عمل GitHub Actions',
};
const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', '.cache', '.claude']);

function countFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    n += e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1;
  }
  return n;
}

const dirs = fs.readdirSync(root, { withFileTypes: true })
  // A nested checkout (git worktree) is a local work copy, not part of this project's structure.
  .filter((e) => e.isDirectory() && !SKIP.has(e.name) && !fs.existsSync(path.join(root, e.name, '.git')))
  .map((e) => e.name)
  .sort();

const rows = dirs.map((d) =>
  `| \`${d}/\` | ${DESCRIPTIONS[d] || '—'} | ${countFiles(path.join(root, d))} |`);
const mainLines = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8').split('\n').length;

const auto = [
  `- الإصدار الحالي: **${pkg.version}** — Electron ${(/(\d+\.\d+\.\d+)/.exec(String(pkg.devDependencies.electron || '')) || [''])[0]}`,
  `- حجم \`electron/main.js\`: ${mainLines} سطراً`,
  '',
  '| المجلد | المحتوى | عدد الملفات |',
  '|---|---|---|',
  ...rows,
].join('\n');

const START = '<!-- AUTO:START -->';
const END = '<!-- AUTO:END -->';
const text = fs.readFileSync(file, 'utf8');
// Keep the file's own line endings (the project keeps CRLF files CRLF).
const eol = text.includes('\r\n') ? '\r\n' : '\n';
const s = text.indexOf(START);
const e = text.indexOf(END);
if (s === -1 || e === -1) throw new Error('AUTO markers missing in PROJECT.md');
const next = text.slice(0, s + START.length) + eol + auto.replace(/\n/g, eol) + eol + text.slice(e);
if (next !== text) {
  fs.writeFileSync(file, next);
  console.log('PROJECT.md updated');
} else {
  console.log('PROJECT.md already up to date');
}

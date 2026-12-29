'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8');
const scripts = Array.from(read('index.html').matchAll(/<script src="([^"]+)"/g), match => match[1])
  .filter(name => ['i18n.js', 'text-utils.js', 'find-bar.js'].includes(name));
assert.deepEqual(scripts, ['i18n.js', 'text-utils.js', 'find-bar.js']);
const sources = scripts.map(name => new vm.Script(read(name), { filename: name }));

const cases = ['en', 'ar', 'EN', 'en-US', ' en ', '', null, undefined, 0, true, ['en'], { toString: () => 'en' }];
for (const value of cases) {
  const expected = value === 'en' ? 'en' : 'ar';
  let input;
  const document = {
    documentElement: { lang: expected === 'en' ? 'ar' : 'en' },
    addEventListener() {},
    body: { append() {} },
    createElement(tag) {
      const node = { dataset: {}, append() {}, setAttribute() {}, addEventListener() {}, focus() {} };
      if (tag === 'input') input = node;
      return node;
    }
  };
  const window = { document, requestAnimationFrame: callback => callback() };
  window.window = window;
  vm.createContext(window);
  for (const source of sources) source.runInContext(window);
  document.documentElement.lang = value;
  assert.equal(window.KINAN_TEXT.lang(), expected);
  window.KINAN_FIND.open();
  assert.equal(window.KINAN_FIND.isOpen(), true);
  const label = window.KINAN_I18N.t(expected, 'kxFind');
  assert.notEqual(label, window.KINAN_I18N.t(expected === 'en' ? 'ar' : 'en', 'kxFind'));
  assert.equal(input.placeholder, label);
}
console.log('Find bar language cases passed:', cases.length);

'use strict';
// Audit 2026-12-06: a printer name must never be able to run PowerShell. The name reaches the script only as a
// base64 literal (alphabet A-Z a-z 0-9 + / =), is decoded inside PowerShell, WQL-escaped there, and used as data.
// So for ANY name the script is the same template with only the base64 token changed.
const assert=require('node:assert/strict');
const {psScript}=require('../electron/printers-win.js');
const names=['HP LaserJet','x"; $(calc) ; "','a`b`$(Start-Process calc)','O\'Brien\'s "Printer"','back\\slash\\','$env:USERPROFILE',
 '@(calc)','"; Remove-Item C:\\ -Recurse; "','\u0645\u0637\u0628\u0639\u0629 \u201cX\u201d','x\r\ncalc','\u2018smart\u2019 \u201cquotes\u201d'];
const token=name=>Buffer.from(String(name),'utf8').toString('base64');
const template=name=>{
 const script=psScript(name),t=token(name);
 assert(script.includes("'"+t+"'"),'the name travels as a single-quoted base64 literal: '+JSON.stringify(name));
 return script.split("'"+t+"'").join("'@'");
};
const base=template(names[0]);
for(const name of names){
 assert.equal(template(name),base,'the script must not change with the name (only its base64 token): '+JSON.stringify(name));
 if(/["$`'\\]/.test(name))assert(!psScript(name).includes(name),'the raw name never appears in the script: '+JSON.stringify(name));
}
assert(/FromBase64String/.test(base),'PowerShell decodes the name itself');
assert(/Replace\('\\','\\\\'\)/.test(base)&&/Replace\("'","\\'"\)/.test(base),'WQL escapes backslash and quote before the filter');
assert(!/-Filter "[^"]*\$\(/.test(base),'no sub-expression in the filter string');
console.log('PASS printers-win: a printer name (quotes, $(), backticks, newlines) can never break out of the PowerShell script.');

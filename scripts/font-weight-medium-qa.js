'use strict';
/* «سماكة الخط: متوسط» must look heavier than «عادي» with every font choice (owner 2026-12-12).
   Medium is 500. Almarai ships only 400 and 700 (its 400 face covers 300-599), Tahoma has only Regular and Bold,
   and a device font often has no 500 either, so 500 fell back to Regular. Fonts without a real 500 take 600,
   which CSS resolves to the next heavier face (Semibold or Bold). */
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const exp=fs.readFileSync(path.join(root,'ui/experience-v2.css'),'utf8');
const design=fs.readFileSync(path.join(root,'ui/design-v2.css'),'utf8');
// Faces each bundled font declares: [min,max] weight ranges.
function faces(family){const out=[];const re=/@font-face\{([^}]*)\}/g;let m;
  while((m=re.exec(exp))){const b=m[1];if(!b.includes('font-family:"'+family+'"'))continue;
    const w=/font-weight:(\d+)(?:\s+(\d+))?/.exec(b);out.push([+w[1],+(w[2]||w[1])]);}return out}
// CSS font matching for a desired weight >500: the face whose range holds it, else the nearest heavier, else lighter.
function resolve(fc,want){const hit=fc.find(([a,b])=>want>=a&&want<=b);if(hit)return want;
  const heavier=fc.filter(([a])=>a>want).map(([a])=>a).sort((x,y)=>x-y);if(heavier.length)return heavier[0];
  return Math.max(...fc.map(([,b])=>b))}
function mediumFor(font){const re=/body:is\(([^)]*)\)\[data-font-weight="medium"\]\{[^}]*--k-fw-medium:(\d+)/g;let m;
  while((m=re.exec(design)))if(m[1].includes('[data-look-font="'+font+'"]'))return +m[2];
  const d=/body\[data-font-weight="medium"\]\{[^}]*--k-fw-medium:(\d+)/.exec(design);assert.ok(d,'default --k-fw-medium on body[data-font-weight="medium"]');return +d[1]}
assert.match(design,/body\[data-font-weight="medium"\]\{[^}]*font-weight:var\(--k-fw-medium\)/,'body text uses --k-fw-medium');
assert.match(design,/:where\(\.kx-action[^{]*\{font-weight:var\(--k-fw-medium\)\}/,'settings controls use --k-fw-medium');
const bundled={plex:'IBM Plex Sans Arabic',cairo:'Cairo',rubik:'Rubik',almarai:'Almarai'};
for(const [key,fam] of Object.entries(bundled)){const fc=faces(fam);assert.ok(fc.length,fam+' faces');
  const regular=resolve(fc,400)<=400?Math.min(...fc.filter(([a,b])=>400>=a&&400<=b).map(()=>400)):400;
  const fcRegular=fc.find(([a,b])=>400>=a&&400<=b);const fcMedium=fc.find(([a,b])=>{const r=resolve(fc,mediumFor(key));return r>=a&&r<=b});
  const variable=fcRegular&&fcRegular[1]>fcRegular[0]+100;
  const heavier=variable?resolve(fc,mediumFor(key))>400:fcMedium!==fcRegular;
  assert.ok(heavier,key+': medium ('+mediumFor(key)+') renders the same face as regular');void regular;}
// System fonts: Tahoma (Regular/Bold only), Segoe UI on Windows 10 (no 500), and a device font of unknown faces.
for(const key of ['tahoma','system','local'])assert.ok(mediumFor(key)>=600,key+': medium must ask 600 so a font without 500 picks its next heavier face');
console.log('font-weight-medium-qa: PASS (medium is heavier than regular for plex, cairo, rubik, almarai, tahoma, system, device font)');

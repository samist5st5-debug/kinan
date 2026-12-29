// Run at repository root with Node 24 --expose-internals.
const {parse} = require('internal/deps/acorn/acorn/dist/acorn')
const {ancestor} = require('internal/deps/acorn/acorn-walk/dist/walk')
const {execFileSync} = require('node:child_process')
const base = '53e3ef9979b756f079093bb9257b1bac71ed5253'
const files = execFileSync('git', ['ls-tree','-r','--name-only',base,'--','electron','ui','windows','web-preview'], {encoding:'utf8'}).split('\n')
  .filter(f => /\.(?:[cm]?js|html)$/.test(f) && !f.includes('/vendor/'))
const data = execFileSync('git',['cat-file','--batch'],{
  input:files.map(f=>base+':'+f+'\n').join(''),maxBuffer:64*1024*1024
})
let cursor = 0
const groups = new Map()
let count = 0
for (const file of files) {
  const start = data.indexOf(10,cursor)+1
  const size = Number(data.toString('ascii',cursor,start).split(' ')[2])
  if (!Number.isInteger(size)) throw Error(file)
  cursor = start+size+1
  const src = data.toString('utf8',start,start+size).replace(/\r\n/g,'\n')
  const blocks = file.endsWith('.html') ? [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)] : [[src,src]]
  for (const block of blocks) {
    const code = block[1]
    const offset = src.slice(0,(block.index || 0) + block[0].indexOf(code)).split('\n').length - 1
    const ast = parse(code,{ecmaVersion:'latest',locations:true,allowReturnOutsideFunction:true,allowImportExportEverywhere:true})
    ancestor(ast,{Function(fn,parents) {
      const p = parents.at(-2)
      const name = fn.id?.name || (p.type === 'VariableDeclarator' ? p.id.name : (p.key?.name || p.key?.value || (p.type === 'AssignmentExpression' && (p.left.name || p.left.property?.name))))
      if (!name) return
      count++
      const body = JSON.stringify(fn.body,(k,v) => ['start','end','loc','raw'].includes(k) ? undefined : v)
      const id = file+':'+(offset+fn.loc.start.line)+':'+fn.loc.start.column+ ' '+name
      for (const key of ['name '+name.toLowerCase(),'body '+body]) {
        if (!groups.has(key)) groups.set(key,[])
        groups.get(key).push(id)
      }
    }})
  }
}

const pairs = new Map()
for (const [key,ids] of groups) {
  ids.forEach((a,i) => {
    for (const b of ids.slice(i+1)) {
      const pair = [a,b].sort().join(' | ')
      pairs.set(pair,(pairs.get(pair)||0) | (key.startsWith('body ') ? 2 : 1))
    }
  })
}
const totals = [0,0,0,0]
for (const [pair,match] of [...pairs].sort()) {
  totals[match]++
  let reason = match === 1 ? 'name only; different syntax, no semantic proof'
    : 'same body; parameters, captures and callers not certified'
  let status = 'unproven'
  if (pair.includes('floating-tabs.js:') && pair.includes('html-text.js:')) {
    status = 'distinct'
    reason = 'Node-disabled renderer cannot require main helper'
  } else if (pair.includes('context-menus.js:182:') && pair.includes('context-menus.js:211:') && pair.endsWith(' addSep')) {
    status = 'consolidated'
    reason = 'both arrays passed explicitly to addMenuSeparator'
  } else if (pair.includes('app-panels.js:18:') && pair.includes('app-panels.js:43:')) {
    reason = 'classic script; lifting formatter adds a shell binding'
  } else if (pair.includes('coupons.js:462:') && pair.includes('coupons.js:602:')) {
    reason = 'page execution scope; shared closure availability unverified'
  } else if (/preload.*:.*\bcb\b/.test(pair)) {
    reason = 'preload callbacks; IPC contract outside change scope'
  }
  if (!process.argv.includes('--summary')) console.log([['','name','body','both'][match],pair,status,reason].join('\t'))
}
console.error({files:files.length,count,nameOnly:totals[1],bodyOnly:totals[2],both:totals[3]})

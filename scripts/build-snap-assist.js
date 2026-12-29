'use strict';
// Compiles windows/snap-assist.cs (0.9.84) into build/snap/KINAN Snap.exe, packed to resources/snap by extraResources.
// Without it (running from source before a build) the snap layouts place the window themselves, as before.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
if(process.platform!=='win32')throw Error('Windows is required to compile the KINAN snap helper.');
const compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
if(!fs.existsSync(compiler))throw Error('The Windows .NET Framework C# compiler is unavailable.');
const out=path.join(root,'build','snap','KINAN Snap.exe');fs.mkdirSync(path.dirname(out),{recursive:true});
execFileSync(compiler,['/nologo','/target:winexe','/optimize+','/out:'+out,path.join(root,'windows','snap-assist.cs')],{stdio:'inherit',shell:false});
execFileSync(out,['--self-test'],{stdio:'inherit',shell:false});console.log('Native snap helper compiled.');

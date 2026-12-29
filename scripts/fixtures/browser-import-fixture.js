'use strict';
// A fake Windows user folder with Chrome (two profiles), Edge (one), Opera (single-profile layout) and Firefox
// (places.sqlite with -wal). Returns env values to hand to discoverSources(), or to set before KINAN starts.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const url=(name,u)=>({type:'url',name,url:u});
const folder=(name,children)=>({type:'folder',name,children});
function chromium(file,bar,other){
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,JSON.stringify({roots:{bookmark_bar:{type:'folder',children:bar},other:{type:'folder',children:other},synced:{type:'folder',children:[]}}}));
}
function makeFixture(root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-import-fx-'))){
 const local=path.join(root,'Local'),roaming=path.join(root,'Roaming');
 const chrome=path.join(local,'Google','Chrome','User Data');
 chromium(path.join(chrome,'Default','Bookmarks'),
  [url('YouTube','https://www.youtube.com/'),folder('Work',[url('Docs','https://docs.example.com/'),url('Bad','javascript:alert(1)'),folder('Deep',[url('Deep link','https://deep.example.com/')])])],
  [url('News','https://news.example.com/'),url('Twice','https://www.youtube.com/')]);
 chromium(path.join(chrome,'Profile 1','Bookmarks'),[url('Shop','https://shop.example.com/')],[]);
 fs.writeFileSync(path.join(chrome,'Local State'),JSON.stringify({profile:{info_cache:{'Default':{name:'شخصي'},'Profile 1':{name:'العمل'}}}}));
 const edge=path.join(local,'Microsoft','Edge','User Data');
 chromium(path.join(edge,'Default','Bookmarks'),[url('Bing','https://www.bing.com/'),url('YouTube again','https://www.youtube.com/')],[folder('Recipes',[url('Kabsa','https://food.example.com/kabsa')])]);
 fs.writeFileSync(path.join(edge,'Local State'),JSON.stringify({profile:{info_cache:{'Default':{name:'Profile 1'}}}}));
 chromium(path.join(roaming,'Opera Software','Opera Stable','Bookmarks'),[url('Opera','https://opera.example.com/')],[]);
 // Firefox
 const ff=path.join(roaming,'Mozilla','Firefox');const prof=path.join(ff,'Profiles','abcd.default-release');fs.mkdirSync(prof,{recursive:true});
 fs.writeFileSync(path.join(ff,'profiles.ini'),'[General]\nStartWithLastProfile=1\n\n[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/abcd.default-release\nDefault=1\n');
 const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(path.join(prof,'places.sqlite'));
 db.exec("PRAGMA journal_mode=WAL;CREATE TABLE moz_places(id INTEGER PRIMARY KEY,url TEXT);CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY,type INTEGER,fk INTEGER,parent INTEGER,position INTEGER,title TEXT,guid TEXT);");
 db.exec("INSERT INTO moz_places VALUES(1,'https://mozilla.example.org/'),(2,'https://ff-menu.example.org/'),(3,'place:sort=8'),(4,'https://ff-folder.example.org/');");
 db.exec("INSERT INTO moz_bookmarks VALUES(1,2,NULL,0,0,'','root________'),(2,2,NULL,1,0,'menu','menu________'),(3,2,NULL,1,1,'toolbar','toolbar_____'),(5,2,NULL,1,3,'unfiled','unfiled_____'),"+
  "(10,1,1,3,0,'Mozilla','aaaaaaaaaaa1'),(11,1,3,3,1,'Most visited','aaaaaaaaaaa2'),(12,2,NULL,3,2,'Reading','aaaaaaaaaaa3'),(13,1,4,12,0,'In folder','aaaaaaaaaaa4'),(14,1,2,2,0,'Menu link','aaaaaaaaaaa5');");
 // left open in WAL mode, the way a running Firefox holds it: the rows sit in places.sqlite-wal
 return {root,env:{LOCALAPPDATA:local,APPDATA:roaming,ProgramFiles:path.join(root,'PF'),'ProgramFiles(x86)':path.join(root,'PF86')},keepOpen:db};
}
module.exports={makeFixture};

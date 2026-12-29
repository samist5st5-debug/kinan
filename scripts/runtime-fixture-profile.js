'use strict';
// Read the real primary profile of a synthetic Electron runtime fixture.
const {safeStorage}=require('electron');
const path=require('node:path');
const {loadProfileStoreAsync}=require('../electron/profile-store.js');
module.exports=async function readFixtureProfile(fixtureDirectory){
 const result=await loadProfileStoreAsync(path.join(fixtureDirectory,'kinan-data.json'),{safeStorage,sanitize:false});
 if(result.status!=='primary')throw Error('Runtime fixture could not read its primary profile');
 return result.value;
};

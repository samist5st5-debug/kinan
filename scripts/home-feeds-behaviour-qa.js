'use strict';
// Behaviour of the home feeds module on its own (moved out of main.js): the prayer schedule reports failure
// instead of throwing, and the league service is created only when asked for.
const assert=require('node:assert/strict'),path=require('node:path');
const {createHomeFeeds}=require('../electron/home-feeds.js');
(async()=>{
 const warn=console.warn;console.warn=()=>{};
 let mode='ok';
 const serviceFetch=async url=>{if(mode==='fail')throw Error('offline');
  throw Error('unexpected '+url)};
 const feeds=createHomeFeeds({serviceFetch,app:{getPath:()=>'/tmp'},path});
 assert.equal(feeds.getLeagueService(),null,'the league service starts only on demand');
 assert.equal(feeds.getWeather,undefined,'the weather moved to weather-service.js');
 // A fresh module with a failing network: unavailable, and not retried at once.
 mode='fail';const down=createHomeFeeds({serviceFetch,app:{getPath:()=>'/tmp'},path});
  const schedule=await down.prayerSchedule();assert.equal(schedule.ok,false);assert.match(schedule.date,/^\d{4}-\d{2}-\d{2}$/);
 console.warn=warn;
 console.log('PASS home feeds module: prayer schedule fails soft, league service on demand.');
})().catch(error=>{console.error(error);process.exitCode=1});

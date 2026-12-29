'use strict';
// The VPNs as one application-lifecycle service (service-registry.js registers it as kinan.vpn).
// It owns no connection logic: the in-browser VPN (browser-vpn.js), its tunnel (browser-tunnel.js) and the
// system-VPN bridge (kinan-vpn.js) work exactly as before. What it adds is one owner for their lifetime:
//   start          watches the tunnel while KINAN runs (no connection is made; only the user connects)
//   healthCheck    a connected VPN whose tunnel process is gone is marked tunnel-stopped and stays fail-closed
//                  (sessions keep pointing at the dead proxy, so pages fail instead of going out directly)
//   emergencyStop  quitting: stop the tunnel and close the system-VPN bridge, nothing else (fail-closed as before)
//   disposeWindow  closing a window never stops the VPN: it belongs to the application, not to a window
const HEALTH_MS=30000;
function createVpnService({getBrowserVpn,getBrowserTunnel,getKinanVpn,healthMs=HEALTH_MS}){
 let stoppedForQuit=false;
 function healthCheck(){
  const vpn=getBrowserVpn(),tunnel=getBrowserTunnel(),state=vpn?.state?.()||{status:'disconnected'};
  const tunnelRunning=!!tunnel?.running?.();
  if(state.status==='connected'&&!tunnelRunning&&state.error!=='tunnel-stopped'){vpn.tunnelExited();return{ok:false,error:'tunnel-stopped',status:'connected',tunnelRunning}}
  return{ok:state.status!=='connected'||(tunnelRunning&&state.verified!==false),status:state.status,tunnelRunning,...(state.error?{error:state.error}:{})};
 }
 function emergencyStop(){
  stoppedForQuit=true;
  try{getKinanVpn()?.close()}catch(error){console.warn('System VPN bridge close failed:',error.message)}
  return Promise.resolve(getBrowserTunnel()?.stop()).catch(error=>console.warn('VPN tunnel stop failed:',error.message));
 }
 return{
  start:({resources})=>{resources.interval(healthCheck,healthMs)},
  stop:async()=>{if(stoppedForQuit)return;await emergencyStop()},
  healthCheck,emergencyStop,
  disposeWindow:()=>{},
  getSettings:()=>({enabled:true})
 };
}
module.exports={createVpnService};

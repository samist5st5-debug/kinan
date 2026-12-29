/* One cubic-bezier solver for KINAN's motion: a CSS cubic-bezier(x1,y1,x2,y2) as a function of progress 0..1 (Newton
 * steps, then bisection). Loaded by the shell (ui/index.html, before kinan-motion.js) and required by the main process
 * (electron/hint-view.js, the tip view's glide), so both sides ease on the same numbers. */
(function(root){
  'use strict';
  function bezier(x1,y1,x2,y2){
    const ax=3*x1-3*x2+1,bx=3*x2-6*x1,cx=3*x1,ay=3*y1-3*y2+1,by=3*y2-6*y1,cy=3*y1;
    const X=t=>((ax*t+bx)*t+cx)*t,Y=t=>((ay*t+by)*t+cy)*t,dX=t=>(3*ax*t+2*bx)*t+cx;
    return k=>{
      if(k<=0)return 0;if(k>=1)return 1;
      let t=k;for(let i=0;i<6;i++){const d=dX(t),e=X(t)-k;if(Math.abs(e)<1e-5)return Y(t);if(Math.abs(d)<1e-6)break;t-=e/d}
      let lo=0,hi=1;t=k;for(let i=0;i<30;i++){const e=X(t)-k;if(Math.abs(e)<1e-5)break;if(e>0)hi=t;else lo=t;t=(lo+hi)/2}
      return Y(t);
    };
  }
  if(typeof module==='object'&&module.exports)module.exports={bezier};else root.KinanCurve=Object.freeze({bezier});
})(this);

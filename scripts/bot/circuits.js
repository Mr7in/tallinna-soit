async () => { const g = window.__game; g.S.muted = true; g.audio.muted = true;
  for (let i=0;i<120 && (document.getElementById('loading').style.display!=='none');i++) await new Promise(r=>setTimeout(r,1000));
  const G=g.game, v=g.vehicle, W=g.world, R=g.roads; const out=[];
  const tick=()=>new Promise(r=>setTimeout(r,0));
  for (const ti of window.__game.game.data.tracks.map((_,i)=>i)) {
    g.freeze=false; g.startGame(); G.startCircuit(ti);
    for (let i=0;i<120 && g.spawning;i++) await new Promise(r=>setTimeout(r,500));
    await new Promise(r=>setTimeout(r,1500)); g.freeze=true;
    const T=G.data.tracks[ti], P=T.pts, n=P.length/3; let k=0; const res={track:T.name, len:T.len, laps:0, simT:0, air:0, maxDrop:0, stuck:0, off:0, resets:0, minClear:9, maxKmh:0, gatesPassed:0, bumps:0, worst:[]};
    const DT=1/60; let lastNext=G.run.next, noProg=0, prevVy=0;
    // countdown
    for(let s=0;s<260;s++){ G.update(DT,false); }
    for (let step=0; step<60*900 && res.laps<1; step++) {
      const p=v.pos;
      // nearest path index ahead
      let best=k, bd=1e9; for(let q=k;q<Math.min(n,k+40);q++){ const d=(P[q*3]-p.x)**2+(P[q*3+1]-p.z)**2; if(d<bd){bd=d;best=q;} } k=best; if(k>n-6 && G.run && G.run.next===0) k=0;
      const sp=Math.abs(v.speed); const la=Math.min(n-1,k+Math.round((10+0.5*sp)/8)+1);
      const tx=P[la*3], tz=P[la*3+1]; const want=Math.atan2(tx-p.x,tz-p.z); let err=want-v.yaw; err=Math.atan2(Math.sin(err),Math.cos(err));
      const vt=Math.max(7, 21-15*Math.min(1,Math.abs(err)/0.45));
      const inp={throttle: sp<vt?1:0, brake: sp>vt+3?0.7:0, steer: Math.max(-1,Math.min(1,err*2.2)), handbrake:false};
      v.update(DT,inp); G.update(DT,false); res.simT+=DT;
      const gy=W.ground(p.x,p.z,p.y+1); const cl=p.y-gy; if(cl<res.minClear)res.minClear=+cl.toFixed(2);
      if(!v.wheels.some(w=>w.contact)) res.air+=DT; if(W.surface(p.x,p.z)===0) res.off+=DT;
      const ay=(v.vel.y-prevVy)/DT; prevVy=v.vel.y; if(Math.abs(ay)>45){ res.bumps++; if(res.worst.length<6) res.worst.push([Math.round(p.x),Math.round(p.z),Math.round(ay)]); }
      if(sp*3.6>res.maxKmh)res.maxKmh=Math.round(sp*3.6);
      if(G.run && G.run.next!==lastNext){ lastNext=G.run.next; res.gatesPassed++; noProg=0; } else noProg++;
      if(G.run) res.laps=G.run.lap;
      if(noProg>60*45){ res.stuck++; res.worst.push(['stuck',Math.round(p.x),Math.round(p.z),k]); noProg=0; const q=Math.min(n-2,k+3); v.place(P[q*3],P[q*3+1],Math.atan2(P[q*3+3]-P[q*3],P[q*3+4]-P[q*3+1])); res.resets++; if(res.resets>6)break; }
      if(step%4===0) R.animate(0);
      if(step%20===0){ W.update(p.x,p.z); R.update(p.x,p.z); await tick(); let w8=0; while(!R.at(p.x,p.z) && w8++<400){ R.animate(0); await new Promise(r=>setTimeout(r,25)); } }
    }
    res.simT=Math.round(res.simT); res.air=+res.air.toFixed(1); res.off=+res.off.toFixed(1); res.best=G.best(T.id)&&+G.best(T.id).t.toFixed(1);
    out.push(res); G.stop(); g.freeze=false;
  }
  return out; }

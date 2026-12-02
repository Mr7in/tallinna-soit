import { readFileSync } from 'node:fs';
import { Vehicle, CAR_SPECS, ASSIST_PRESETS } from '../../src/vehicle.js';
import { loadJolt, JoltSim } from '../../src/jolt-vehicle.js';
await loadJolt();
const B = JSON.parse(readFileSync('.cache/band.json','utf8'));
const P = B.chain.map(([x,z])=>({x,z})); const cum=[0]; for (let i=1;i<P.length;i++) cum.push(cum[i-1]+Math.hypot(P[i].x-P[i-1].x,P[i].z-P[i-1].z));
const NR = B.rows.length, NC = B.rows[0].length/2, SMAX = NR*B.ds;
let segHint = 1;
function proj(x,z){ let best=1e18, bs=0, bl=0, bi=segHint; const lo=Math.max(1,segHint-3), hi=Math.min(P.length-1, segHint+3);
  for (let i=lo;i<=hi;i++){ const ax=P[i-1].x, az=P[i-1].z, dx=P[i].x-ax, dz=P[i].z-az, L=Math.sqrt(dx*dx+dz*dz); const u=Math.max(0,Math.min(L,((x-ax)*dx+(z-az)*dz)/L)); const px=ax+dx/L*u, pz=az+dz/L*u; const d=(x-px)**2+(z-pz)**2; if(d<best){best=d;bs=cum[i-1]+u; bl= -((x-ax)*(-dz/L) + 0) ; bl = ((x-ax)*(-dz) + (z-az)*(dx))/L*-1; bi=i;} }
  return [bs, bl, bi]; }
// lateral: row sample at l => x = p.x - dz*l, z = p.z + dx*l  (dx,dz unit). so l = -(x-px)*dz + (z-pz)*dx
function proj2(x,z){ let best=1e18, bs=0, bl=0, bi=segHint; const lo=Math.max(1,segHint-3), hi=Math.min(P.length-1, segHint+3);
  for (let i=lo;i<=hi;i++){ const ax=P[i-1].x, az=P[i-1].z, L=cum[i]-cum[i-1], dx=(P[i].x-ax)/L, dz=(P[i].z-az)/L; const u=Math.max(0,Math.min(L,(x-ax)*dx+(z-az)*dz)); const px=ax+dx*u, pz=az+dz*u; const d=(x-px)**2+(z-pz)**2; if(d<best){best=d;bs=cum[i-1]+u; bl=-(x-px)*dz+(z-pz)*dx; bi=i;} }
  return [bs, bl, bi]; }
function cell(x,z){ const [s,l]=proj2(x,z); const fr=Math.max(0,Math.min(NR-1.001, s/B.ds)), fc=Math.max(0,Math.min(NC-1.001,(l-B.l0)/B.dl)); return [fr,fc]; }
const H=(r,c)=>B.rows[r][c*2]/1000, S=(r,c)=>B.rows[r][c*2+1];
const world = {
  ground(x,z){ const [fr,fc]=cell(x,z); const r=Math.floor(fr), c=Math.floor(fc), a=fr-r, b=fc-c; return (H(r,c)*(1-b)+H(r,c+1)*b)*(1-a)+(H(r+1,c)*(1-b)+H(r+1,c+1)*b)*a; },
  height(x,z){ return this.ground(x,z); },
  groundNormal(x,z,y,o){ const e=1; const dx=this.ground(x+e,z)-this.ground(x-e,z), dz=this.ground(x,z+e)-this.ground(x,z-e); return o.set(-dx,2*e,-dz).normalize(); },
  surface(x,z){ const [fr,fc]=cell(x,z); return S(Math.round(fr), Math.round(fc)); },
  treesNear:(x,z,r,o)=>{o.length=0;return o;}, inBush:()=>0, closest:()=>null };
const at = s => { let i=1; while (i<P.length-1 && cum[i]<s) i++; const f=(s-cum[i-1])/(cum[i]-cum[i-1]||1); return {x:P[i-1].x+(P[i].x-P[i-1].x)*f, z:P[i-1].z+(P[i].z-P[i-1].z)*f}; };
const args = Object.fromEntries(process.argv.slice(2).map(a=>a.split('=')));
const CAR = args.car||'evo', PHYS = args.phys||'jolt', AID = args.aid||'pro', KM = +(args.km||1.9), TUNE = JSON.parse(args.tune||'{}'), TARGET=+(args.v||90);
const sim = PHYS==='jolt' ? new JoltSim(null) : null;
const v = new Vehicle(world); if (sim) { sim.v=v; v.sim=sim; v.physics='jolt'; } v.tune=TUNE; v.setSpec(CAR_SPECS.find(c=>c.id===CAR)); v.setAssist(ASSIST_PRESETS[AID]);
const p0=at(5), p1=at(15); v.place(p0.x,p0.z,Math.atan2(p1.x-p0.x,p1.z-p0.z));
const V=v.pos.constructor, dt=1/144, inp={throttle:0,brake:0,steer:0,handbrake:false,analog:true};
const MAN=(args.man||'350:flick,700:drift,1000:flick,1300:drift,1600:flick').split(',').filter(Boolean).map(q=>{const [a,b]=q.split(':');return [+a,b];});
let man=null, mt=0, t=0, s=0; const out=[], ev=[];
while (s < KM*1000 && s < SMAX-30 && t < 300) {
  const [sp_, off, si] = proj2(v.pos.x, v.pos.z); s=sp_; segHint=si;
  const speed=v.speed*3.6, look=at(s+8+Math.max(0,v.speed)*0.7);
  const fwd=new V(0,0,1).applyQuaternion(v.quat), left=new V(1,0,0).applyQuaternion(v.quat);
  const dx=look.x-v.pos.x, dz=look.z-v.pos.z, ang=Math.atan2(dx*left.x+dz*left.z, dx*fwd.x+dz*fwd.z);
  let steer=Math.max(-1,Math.min(1,ang*2.2)), target=TARGET, hand=false;
  for (const [ms,kind] of MAN) if (!man && s>ms && s<ms+5) { man=kind; mt=0; ev.push([kind,Math.round(s),Math.round(speed)]); }
  if (man) { mt+=dt; if (man==='flick'){ steer = mt<0.35?0.8:mt<0.7?-0.8:steer; if(mt>0.7) man=null; } else { hand=mt<0.45; steer = mt<1.2?1:steer; target=70; if(mt>1.6) man=null; } }
  inp.steer=steer; inp.handbrake=hand; inp.throttle=hand?0:Math.max(0,Math.min(1,(target-speed)*0.08+0.25)); inp.brake=speed>target+12?0.5:0;
  v.update(dt, inp); t+=dt;
  const gy=world.ground(v.pos.x,v.pos.z), up=new V(0,1,0).applyQuaternion(v.quat);
  out.push([+t.toFixed(3),Math.round(s),+speed.toFixed(1),+(v.pos.y-gy).toFixed(3),+v.vel.y.toFixed(2),+(Math.asin(Math.max(-1,Math.min(1,left.y)))*57.3).toFixed(1),+(Math.asin(Math.max(-1,Math.min(1,fwd.y)))*57.3).toFixed(1),v.wheels.map(q=>q.contact?1:0).join(''),v.wheels.map(q=>q.surf).join(''),+off.toFixed(1),man||'',+(v.slide*57.3).toFixed(0),+inp.steer.toFixed(2),v.wheels.map(q=>+q.len.toFixed(2)).join(' '),+v.steer.toFixed(3)]);
  if (up.y<0.2){ ev.push(['ROLLOVER',Math.round(s)]); break; }
}
const any=out.filter(o=>o[7].includes('0')).length, two=out.filter(o=>o[7].split('0').length>2).length;
console.log(`${PHYS} ${CAR} ${AID} ${JSON.stringify(TUNE)}: ${out.length} steps, ${out[out.length-1][1]} m | wheel off ${any} | 2+ off ${two} | max roll ${Math.max(...out.map(o=>Math.abs(o[5]))).toFixed(0)} | max|vy| ${Math.max(...out.map(o=>Math.abs(o[4]))).toFixed(2)} | max h ${Math.max(...out.map(o=>o[3])).toFixed(2)} | max off-line ${Math.max(...out.map(o=>Math.abs(o[9]))).toFixed(1)}`);
console.log('events', JSON.stringify(ev));
if (args.dump) { const fs = await import('node:fs'); fs.writeFileSync(args.dump, JSON.stringify(out)); }

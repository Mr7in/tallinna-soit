// Asphalt drawn over paving (grey shards): run with scripts/walls/probe.py "x,z" "$(sed 's/__X/x/;s/__Z/z/' scripts/sweep/paving-overlap.js)"
// counts 0.5 m points in a 120 m box where an asphalt or car park surface lies over 2 cm above a pavement or footway
const R=g.roads, M=R.mats; const want={paving:M.paving,asphalt:M.asphalt,walk:M.walk,parking:M.parking};
const X0=__X,Z0=__Z,RAD=60; const meshes=[];
R.group.traverse(o=>{ if(!o.isMesh||!o.geometry||!o.geometry.index) return; for(const k in want) if(o.material===want[k]) meshes.push([k,o]); });
const tris={}; for(const k in want) tris[k]=[];
for(const [k,o] of meshes){ o.updateMatrixWorld(); const e=o.matrixWorld.elements; const p=o.geometry.attributes.position.array, I=o.geometry.index.array;
 const P=i=>[p[3*i]+e[12],p[3*i+1]+e[13],p[3*i+2]+e[14]];
 for(let t=0;t<I.length;t+=3){const a=P(I[t]),b=P(I[t+1]),c=P(I[t+2]); const mx=Math.min(a[0],b[0],c[0]),Mx=Math.max(a[0],b[0],c[0]),mz=Math.min(a[2],b[2],c[2]),Mz=Math.max(a[2],b[2],c[2]); if(Mx<X0-RAD||mx>X0+RAD||Mz<Z0-RAD||mz>Z0+RAD) continue; tris[k].push([a,b,c,mx,Mx,mz,Mz]);}}
const hAt=(L,x,z)=>{let best=-1e9; for(const [a,b,c,mx,Mx,mz,Mz] of L){ if(x<mx||x>Mx||z<mz||z>Mz) continue; const d=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]); if(Math.abs(d)<1e-9) continue; const u=((b[2]-c[2])*(x-c[0])+(c[0]-b[0])*(z-c[2]))/d, v=((c[2]-a[2])*(x-c[0])+(a[0]-c[0])*(z-c[2]))/d, w=1-u-v; if(u<-1e-6||v<-1e-6||w<-1e-6) continue; best=Math.max(best,a[1]*u+b[1]*v+c[1]*w);} return best;};
let n=0,hid={},ex=[]; for(let x=X0-RAD;x<=X0+RAD;x+=0.5) for(let z=Z0-RAD;z<=Z0+RAD;z+=0.5){ for(const top of ['paving','walk']){ const hp=hAt(tris[top],x,z); if(hp<-1e8) continue; n++; for(const k of ['asphalt','parking']){ const ha=hAt(tris[k],x,z); if(ha>hp+0.02){ hid[top+'<'+k]=(hid[top+'<'+k]||0)+1; if(ex.length<40) ex.push([x,z,top,k,+(ha-hp).toFixed(3)]); } } } }
return {meshes:meshes.length,tris:Object.fromEntries(Object.entries(tris).map(([k,v])=>[k,v.length])),n,hid,ex};

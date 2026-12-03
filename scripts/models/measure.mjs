// Prints the bounds of every material of a built car (public/models/<id>.glb) in the body frame: node measure.mjs <glb> [material regex]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [,,f,re]=process.argv; const d=await io.read(f); await d.transform(dequantize());
const R=re?new RegExp(re,'i'):null;
for(const n of d.getRoot().getDefaultScene().listChildren()){ const m=n.getMesh(); if(!m||n.getName()!=='body') continue; const M=n.getWorldMatrix();
 for(const p of m.listPrimitives()){ const nm=p.getMaterial()?.getName()||''; if(R&&!R.test(nm)) continue; const a=p.getAttribute('POSITION'); const v=[];let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
  for(let i=0;i<a.getCount();i++){a.getElement(i,v); const w=[0,1,2].map(k=>M[k]*v[0]+M[4+k]*v[1]+M[8+k]*v[2]+M[12+k]); for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);}}
  const c=p.getMaterial()?.getBaseColorFactor();
  console.log(nm.padEnd(50), 'x',mn[0].toFixed(3),mx[0].toFixed(3),'y',mn[1].toFixed(3),mx[1].toFixed(3),'z',mn[2].toFixed(3),mx[2].toFixed(3), c?c.map(x=>x.toFixed(2)).join(','):'', p.getMaterial()?.getEmissiveFactor()?.map(x=>x.toFixed(2)).join(','));}}

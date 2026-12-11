// Dumps a built car's body triangles in the body frame: node dump.mjs <glb> <out.json>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import fs from 'fs';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [,,f,out]=process.argv; const d=await io.read(f); await d.transform(dequantize());
const R={};
for(const n of d.getRoot().getDefaultScene().listChildren()){ const m=n.getMesh(); if(!m) continue; const M=n.getWorldMatrix();
 for(const p of m.listPrimitives()){ const nm=n.getName()+'/'+(p.getMaterial()?.getName()||''); const a=p.getAttribute('POSITION'), ix=p.getIndices(); const v=[]; const P=[];
  for(let i=0;i<a.getCount();i++){a.getElement(i,v); P.push(...[0,1,2].map(k=>+(M[k]*v[0]+M[4+k]*v[1]+M[8+k]*v[2]+M[12+k]).toFixed(4)));}
  R[nm]={p:P,i:ix?Array.from(ix.getArray()):null,c:p.getMaterial()?.getBaseColorFactor()}; }}
fs.writeFileSync(out,JSON.stringify(R));

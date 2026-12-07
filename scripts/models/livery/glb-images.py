import json,struct,sys,os
f=sys.argv[1]; out=sys.argv[2]; os.makedirs(out,exist_ok=True)
b=open(f,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+n])
off=20+n; bl=struct.unpack('<I',b[off:off+4])[0]; bin_=b[off+8:off+8+bl]
for i,im in enumerate(j.get('images',[])):
    bv=j['bufferViews'][im['bufferView']]; data=bin_[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']]
    ext={'image/webp':'webp','image/png':'png','image/jpeg':'jpg'}.get(im.get('mimeType'),'bin')
    p=f"{out}/{i}_{(im.get('name') or '').replace('/','_')}.{ext}"; open(p,'wb').write(data); print(p,len(data))
for i,t in enumerate(j.get('textures',[])): print('tex',i,t)
for i,m in enumerate(j.get('materials',[])): print('mat',i,m.get('name'),json.dumps(m.get('pbrMetallicRoughness',{}).get('baseColorTexture')), m.get('emissiveTexture'))

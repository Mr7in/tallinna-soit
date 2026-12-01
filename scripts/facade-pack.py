# Packs Maa- ja Ruumiamet photo facades (I3S nodes) into one file per 250 m chunk for the R2 bucket (facades/v1/).
# Inputs, as used on 1 Dec 2026: /tmp/fac/f_<chunk>.bin (the old per-chunk node index: res, x, z, y, r, texels, verts),
# /tmp/facdl/t/<res> and /tmp/facdl/g/<res> (each node's textures/0 and geometries/0 from the scene service),
# /tmp/live/manifest.json (public/city/manifest.json). Output: /tmp/facpk/<chunk>.bin, read by src/facades.js.
# Layout: "TRF1", pages, vertices, 0; per page: texture bytes, first vertex, vertex count, page height;
# then uv f32 x2, uvRegion u16 x4, position i16 x3 (2 cm units from the chunk centre), normal i8 x3, then the WebP pages.
import sys, os, glob, struct, gzip, io, json, math
import numpy as np
from PIL import Image
from multiprocessing import Pool
PAGE=2048; PAD=2; Q=0.02
man=json.load(open('/tmp/live/manifest.json')); GE,GN,C=man['gridE'],man['gridN'],man['chunk']
OE,ON=542000,6589000
def geom(res):
    b=open(f'/tmp/facdl/g/{res}','rb').read()
    if b[:2]==b'\x1f\x8b': b=gzip.decompress(b)
    vc=struct.unpack_from('<I',b,0)[0]; o=8
    pos=np.frombuffer(b,'<f4',vc*3,o).reshape(-1,3); o+=vc*12; o+=vc*12
    uv=np.frombuffer(b,'<f4',vc*2,o).reshape(-1,2); o+=vc*8; o+=vc*4
    reg=np.frombuffer(b,'<u2',vc*4,o).reshape(-1,4)
    return pos,uv,reg
def pack(key):
    out=f'/tmp/facpk/{key}.bin'
    if os.path.exists(out): return key,os.path.getsize(out),0
    cx,cy=map(int,key.split('_'))
    X0=GE+cx*C+C/2-OE; Z0=-(GN+cy*C+C/2-ON)
    idx=np.frombuffer(open(f'/tmp/fac/f_{key}.bin','rb').read(),'<f4').reshape(-1,7)
    items=[]
    for res,x,z,y,r,tex,verts in idx:
        res=int(res)
        try:
            im=Image.open(f'/tmp/facdl/t/{res}').convert('RGB'); pos,uv,reg=geom(res)
        except Exception as e:
            continue
        if im.width>PAGE-2*PAD or im.height>PAGE-2*PAD:
            k=min((PAGE-2*PAD)/im.width,(PAGE-2*PAD)/im.height); im=im.resize((max(1,int(im.width*k)),max(1,int(im.height*k))),Image.LANCZOS)
        items.append((im,pos,uv,reg,x,y,z))
    if not items: return key,0,0
    items.sort(key=lambda t:-t[0].height)
    pages=[]; cur=None
    place=[]
    for it in items:
        im=it[0]; w,h=im.width+2*PAD,im.height+2*PAD
        if cur is None or (cur['x']+w>PAGE and cur['y']+cur['rowh']+h>PAGE):
            cur={'img':Image.new('RGB',(PAGE,PAGE),(120,120,120)),'x':0,'y':0,'rowh':0,'used':0}; pages.append(cur)
        if cur['x']+w>PAGE: cur['y']+=cur['rowh']; cur['x']=0; cur['rowh']=0
        px,py=cur['x']+PAD,cur['y']+PAD
        cur['img'].paste(im.resize((w,h),Image.NEAREST),(cur['x'],cur['y'])); cur['img'].paste(im,(px,py))
        cur['x']+=w; cur['rowh']=max(cur['rowh'],h); cur['used']=max(cur['used'],cur['y']+cur['rowh'])
        place.append((len(pages)-1,px,py,im.width,im.height))
    blobs=[]; dims=[]
    for p in pages:
        H=min(PAGE,(p['used']+3)//4*4); img=p['img'].crop((0,0,PAGE,H)); bio=io.BytesIO(); img.save(bio,'WEBP',quality=80,method=2); blobs.append(bio.getvalue()); dims.append(H)
    P=[];U=[];R=[];Nn=[];ranges=[]
    v0=0
    for pi in range(len(pages)):
        cnt=0
        for it,pl in zip(items,place):
            if pl[0]!=pi: continue
            im,pos,uv,reg,x,y,z=it; _,px,py,w,h=pl
            wp=np.empty((len(pos),3),'f8'); wp[:,0]=x+pos[:,0]-X0; wp[:,1]=y+pos[:,2]; wp[:,2]=z-pos[:,1]-Z0
            n=len(wp)//3*3; wp=wp[:n]; uv=uv[:n]; reg=reg[:n].astype('f8')/65535
            t=wp.reshape(-1,3,3); nr=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); ln=np.linalg.norm(nr,axis=1,keepdims=True); nr=nr/np.maximum(ln,1e-9)
            nr=np.repeat(nr,3,axis=0)
            rg=np.empty_like(reg); rg[:,0]=(px+reg[:,0]*w)/PAGE; rg[:,2]=(px+reg[:,2]*w)/PAGE; rg[:,1]=(py+reg[:,1]*h)/dims[pi]; rg[:,3]=(py+reg[:,3]*h)/dims[pi]
            P.append(np.clip(np.round(wp/Q),-32767,32767).astype('<i2')); U.append(uv.astype('<f4')); R.append(np.clip(np.round(rg*65535),0,65535).astype('<u2')); Nn.append(np.round(nr*127).astype('i1')); cnt+=n
        ranges.append((v0,cnt)); v0+=cnt
    P=np.concatenate(P);U=np.concatenate(U);R=np.concatenate(R);Nn=np.concatenate(Nn); V=len(P)
    pad=lambda b: b+b'\0'*((4-len(b)%4)%4)
    head=struct.pack('<4sIII',b'TRF1',len(pages),V,0)
    for (a,c),bl,H in zip(ranges,blobs,dims): head+=struct.pack('<IIII',len(bl),a,c,H)
    data=head+U.tobytes()+R.tobytes()+pad(P.tobytes())+pad(Nn.tobytes())+b''.join(blobs)
    open(out+'.tmp','wb').write(data); os.rename(out+'.tmp',out)
    return key,len(data),len(pages)
if __name__=='__main__':
    keys=sorted(os.path.basename(f)[2:-4] for f in glob.glob('/tmp/fac/f_*.bin'))
    if len(sys.argv)>1: keys=sys.argv[1:]
    tot=0; pg=0; n=0; big=0
    with Pool(int(os.environ.get('NP','4'))) as pool:
        for key,sz,p in pool.imap_unordered(pack,keys,chunksize=4):
            tot+=sz; pg+=p; n+=1; big=max(big,sz)
    print('packs',n,'total MB',round(tot/1e6),'pages (new)',pg,'biggest MB',round(big/1e6,1))

import sys,json,base64,asyncio,io
from playwright.async_api import async_playwright
from PIL import Image
async def main():
  ids=sys.argv[1].split(','); pre=sys.argv[2]; opt=sys.argv[3] if len(sys.argv)>3 else '{}'
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'])
    pg=await b.new_page(viewport={'width':800,'height':450}); pg.on('pageerror',lambda e:print('E',e)); pg.on('console',lambda m: print('C',m.text) if 'warn' in m.type or 'error' in m.type else None)
    await pg.goto('http://localhost:5199/scripts/cockpit/pose.html'); await pg.wait_for_function('window.ready',timeout=180000)
    for i in ids:
      r=await pg.evaluate(f"pose('{i}',{opt})")
      if not r: print('no steer',i); continue
      ims=[Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))) for u in r]
      S=Image.new('RGB',(1600,450*((len(ims)+1)//2)))
      for k,im in enumerate(ims): S.paste(im,((k%2)*800,(k//2)*450))
      S.save(f'{pre}{i}.jpg',quality=82); print(i,flush=True)
    await b.close()
asyncio.run(main())

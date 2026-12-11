# python3 check.py id views.json marks.json outprefix  -> contact sheet
import sys,json,base64,asyncio,io
from playwright.async_api import async_playwright
from PIL import Image
async def main():
  jobs=json.load(open(sys.argv[1]))  # [{id, views, marks, out}]
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'])
    pg=await b.new_page(viewport={'width':640,'height':480}); pg.on('pageerror',lambda e:print('E',e))
    await pg.goto('http://localhost:5199/scripts/cockpit/check.html'); await pg.wait_for_function('window.ready',timeout=120000)
    for j in jobs:
      r=await pg.evaluate(f"check({json.dumps(j['id'])},{json.dumps(j['views'])},{json.dumps(j.get('marks',[]))})")
      ims=[Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))) for u in r]
      n=len(ims); cols=min(3,n); rows=(n+cols-1)//cols
      S=Image.new('RGB',(640*cols,480*rows))
      for i,im in enumerate(ims): S.paste(im,((i%cols)*640,(i//cols)*480))
      S.save(j['out'],quality=85); print(j['out'],flush=True)
    await b.close()
asyncio.run(main())

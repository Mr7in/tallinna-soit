import sys,json,base64,asyncio
from playwright.async_api import async_playwright
async def main():
  url=sys.argv[1]; views=json.loads(sys.argv[2]); pre=sys.argv[3]
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'])
    pg=await b.new_page(viewport={'width':900,'height':700}); pg.on('console',lambda m:print('C',m.text)); pg.on('pageerror',lambda e:print('E',e))
    await pg.goto('http://localhost:5199/scripts/cockpit/view.html'); await pg.wait_for_function('window.ready')
    r=await pg.evaluate(f"shot({json.dumps(url)},{json.dumps(views)})")
    print(r['box'])
    for i,u in enumerate(r['out']): open(f'{pre}{i}.jpg','wb').write(base64.b64decode(u.split(',')[1]))
    await b.close()
asyncio.run(main())

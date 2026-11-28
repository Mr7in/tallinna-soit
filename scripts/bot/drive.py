import sys, json, asyncio
from playwright.async_api import async_playwright
# usage: drive.py <url> <js file> [shot.png]
async def main():
    url, jsf = sys.argv[1], sys.argv[2]
    shot = sys.argv[3] if len(sys.argv) > 3 else None
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"])
        pg = await b.new_page(viewport={"width":1000,"height":600})
        errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type=="error" else None)
        await pg.goto(url)
        await pg.wait_for_timeout(1500)
        try:
            r = await pg.evaluate(open(jsf).read())
        except Exception as e:
            r = "EVAL FAILED " + str(e)[:300]
        print(json.dumps(r, indent=1)[:6000])
        if shot: await pg.screenshot(path=shot)
        print("ERRORS", errs[:8])
        await b.close()
asyncio.run(main())

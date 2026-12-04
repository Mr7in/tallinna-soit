# Renders public/cars/<id>.webp for the car ids given (default: every car without an icon). Needs `npx vite --port 5199` running.
import sys, re, os, io, base64, asyncio
from PIL import Image
from playwright.async_api import async_playwright
ids = sys.argv[1:] or [i for i in re.findall(r"\bid: '([a-z0-9]+)'", open('src/vehicle.js').read()) if not os.path.exists(f'public/cars/{i}.webp')]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1500, 'height': 850})
        pg.on('pageerror', lambda e: print('E', e))
        await pg.goto('http://localhost:5199/scripts/icons/icons.html')
        await pg.wait_for_function('window.ready', timeout=120000)
        for i in ids:
            url = await pg.evaluate(f"shoot('{i}')")
            im = Image.open(io.BytesIO(base64.b64decode(url.split(',')[1]))).convert('RGBA')
            im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())  # the car alone, then fitted with a small margin
            k = min(339 / im.width, 186 / im.height)
            im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
            out = Image.new('RGBA', (355, 198), (0, 0, 0, 0)); out.paste(im, ((355 - im.width) // 2, (198 - im.height) // 2)); im = out
            im.save(f'public/cars/{i}.webp', quality=88, method=6)
            print(i, os.path.getsize(f'public/cars/{i}.webp'))
        await b.close()
asyncio.run(main())

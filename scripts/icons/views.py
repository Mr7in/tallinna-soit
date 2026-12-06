# Pictures of a car model from five sides (front 3/4, front, side, back, top, rear 3/4) in one sheet, to look at a
# model before it ships. Needs `npx vite --port 5199` running. python3 scripts/icons/views.py <id> out.jpg [colour index]
import sys, base64, asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1500, 'height': 850})
        pg.on('pageerror', lambda e: print('E', e))
        await pg.goto('http://localhost:5199/scripts/icons/icons.html')
        await pg.wait_for_function('window.ready', timeout=120000)
        url = await pg.evaluate(f"views('{sys.argv[1]}', {sys.argv[3] if len(sys.argv) > 3 else 0})")
        open(sys.argv[2], 'wb').write(base64.b64decode(url.split(',')[1]))
        await b.close()
asyncio.run(main())

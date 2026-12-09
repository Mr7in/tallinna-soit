# Check sheets of cars as they drive (plates, lit brake and reversing lamps, wheels where the suspension holds them) and
# the arch numbers. Needs `npx vite --port 5199` and a settle file from `node scripts/models/settle.mjs > settle.json`.
# python3 scripts/icons/carcheck.py settle.json outdir [id ...]   (env MEASURE=1 also writes outdir/measure.json)
import sys, os, json, base64, asyncio
from playwright.async_api import async_playwright
async def main():
    S = json.load(open(sys.argv[1])); out = sys.argv[2]; ids = sys.argv[3:] or list(S)
    os.makedirs(out, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1000, 'height': 700})
        pg.on('pageerror', lambda e: print('E', e))
        await pg.goto('http://localhost:5199/scripts/icons/carcheck.html')
        await pg.wait_for_function('window.ready', timeout=120000)
        M = {}
        for i in ids:
            s = S[i]; lift = round(s['y'] - 0.56, 3)
            url = await pg.evaluate(f"inspect('{i}', {json.dumps(s['wc'])}, {lift}, {os.environ.get('OPT', '{}')})")
            open(f'{out}/{i}.jpg', 'wb').write(base64.b64decode(url.split(',')[1]))
            if os.environ.get('MEASURE'): M[i] = await pg.evaluate(f"measure('{i}')")
            print(i, flush=True)
        if M: json.dump(M, open(f'{out}/measure.json', 'w'))
        await b.close()
asyncio.run(main())

# Smoke playtest

Opens the built game in a real browser (Playwright, software WebGL, no GPU needed), waits for the load, starts a free
roam drive with real key presses and checks what a person would notice at once: a blank or frozen picture, script
errors, files that fail to load, a car that does not move, brake or steer, or falls through the ground.

    npm run build && npx vite preview --port 4173 &
    npm run playtest
    npm run playtest -- phys=jolt car=evo        # also: phys=wreck, out=<folder>, frames=<n>, a URL

Needs Python Playwright with Chromium and Pillow (`pip install playwright pillow && python3 -m playwright install chromium`)
and the map in public/city. About 5 minutes a run. Exit code 0 = every check passed.

Pictures (1-menu, 2-start, 3-driving, 4-steering, 5-end) and report.json land in .cache/playtest: look at them when a
check fails. It can also run against the live site: `npm run playtest -- https://tallinn.racing/`.

The lap bot in scripts/bot drives every circuit; this one is the quick "does the game still start and drive" check.

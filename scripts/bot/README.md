# Bot test

An autopilot drives one lap of every circuit with rendering frozen and reports gates passed, air time,
hard bumps and places where it got stuck.

    npm run build && npx vite preview --port 4173 &
    python3 scripts/bot/drive.py http://localhost:4173/ scripts/bot/circuits.js

Needs Python Playwright with Chromium (`pip install playwright && python3 -m playwright install chromium`).
Pass: every track shows `laps: 1`, `stuck: 0`, `resets: 0`.

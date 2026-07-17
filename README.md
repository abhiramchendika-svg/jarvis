# J.A.R.V.I.S. — Voice-First Personal AI Assistant

A dark, arc-reactor-blue HUD assistant that runs as an installable PWA. Chat by voice or text, get streamed Claude replies read aloud in a British voice, plus news briefings, reminders, notes, and a coding copilot.

## Run locally

1. **Launch a local server** (needed for mic and PWA install):
   - Windows: double-click `START-JARVIS.bat` (uses Python), or
   - Any OS: `python -m http.server 8321` in this folder, then open http://localhost:8321
   - Use **Chrome or Edge** — speech recognition requires them.
2. Open **CONFIG** (gear icon) and add your **Anthropic API key** (console.anthropic.com). Save.
3. Optional keys:
   - **ElevenLabs** (elevenlabs.io) — high-quality British voice "Daniel" by default. Without it, JARVIS falls back to your browser's best en-GB voice.
   - **NewsAPI** (newsapi.org, free) — powers "Jarvis, brief me".
4. Allow **microphone**, **location** (weather greeting), and **notifications** (reminders) when prompted.

## Deploy online (Vercel)

The app is static plus one serverless function (`api/news.js` — a keyless proxy so NewsAPI briefings work outside localhost).

1. Push this folder to GitHub (see below).
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import the repo.
3. Framework preset: **Other**. No build command, no env vars. Deploy.
4. Share the resulting `https://<project>.vercel.app` URL. Every visitor adds **their own** API keys in CONFIG — keys stay in their browser, and you're never billed for their usage.

HTTPS on Vercel means mic, install-as-app, and notifications all work for anyone you share it with. Each visitor's settings, history, and memory are private to their own browser.

## Push to GitHub

```bash
git init
git add .
git commit -m "J.A.R.V.I.S. — voice-first personal AI assistant (PWA)"
git branch -M main
git remote add origin https://github.com/<your-username>/jarvis.git
git push -u origin main
```

(Create the empty `jarvis` repo on github.com first, or use `gh repo create jarvis --public --source . --push`.)

## Install as a desktop app

At the site (localhost or your Vercel URL) in Chrome/Edge, click the install icon in the address bar ("Install J.A.R.V.I.S."). It opens in its own window with the HUD theme.

## Using it

- **Ctrl+Space** or the mic button: push-to-talk. Speak; it sends when you pause.
- **Wake word**: enable in CONFIG, then say "Jarvis, …" hands-free.
- **Voice commands handled locally**: "brief me", "remind me at 5pm to…", "remind me in 20 minutes to…", "clear history", "stop".
- **Panels** (keys 1–6): Chat, Code copilot, News, Tasks, Notes, Config.
- **Code mode**: syntax-highlighted blocks with COPY buttons; set your stack in CONFIG.
- **Transcript**: searchable, exportable to Markdown, clearable. Everything persists in localStorage — nothing leaves the browser except the API calls.
- **Memory**: add facts in CONFIG → MEMORY (one per line); they're injected into every conversation.

## Files

`index.html` · `styles.css` · `app.js` · `manifest.json` · `sw.js` · `icons/` · `api/news.js` (Vercel function) · `START-JARVIS.bat` (local launcher)

No build step. In-character error handling throughout ("I appear to be having connectivity issues, Sir.").

## License

MIT

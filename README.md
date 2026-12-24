# Bingo Buddy — Deployment Guide

Zero-dependency Node.js app: `server.js` + `public/`. No build step, no npm install.

## Run locally (any machine with Node.js)
```bash
node server.js
# open http://localhost:8080
```

## Option A: Render (free, no card — recommended)
Free plan sleeps after ~15 min idle; first visit after that takes ~1 min to wake.
Keep the Host page open during game night so it stays awake.

1. **GitHub** (https://github.com) — create a free account, then
   **New repository** named `bingo-buddy` (Public).
2. **Upload the app**: on a computer, unzip `bingo-buddy.zip`, open the folder,
   and drag ALL its contents into the GitHub repo page
   (*Add file → Upload files*). Keep the `public/` folder structure intact —
   commit with the default message.
3. **Render** (https://render.com) — sign up free (*Continue with GitHub*).
4. **New → Blueprint** → select the `bingo-buddy` repo → **Apply**.
   Render reads `render.yaml` automatically (free plan, `node server.js`).
5. Wait ~1–2 minutes for the first deploy. Your permanent public link appears
   in the dashboard, like:
   `https://bingo-buddy.onrender.com`
6. Open that link on your phone and test: Host a Game → Join from another
   phone/browser → call numbers → BINGO.
7. Put the link in your TikTok bio / WhatsApp status. (Later, buy any cheap
   domain and attach it in Settings → Custom Domains.)

Troubleshooting: a `502` right after deploying usually means "still starting" —
wait a minute and refresh, or check the **Logs** tab in Render.

## Option B: Railway (alternative)
1. https://railway.app → sign up → **New Project → Deploy from GitHub repo**
2. Select `bingo-buddy`; start command is detected from `package.json`
   (`node server.js`) — also set it manually if asked.
3. Settings → Networking → **Generate Domain** → permanent link.

## Option C: Any VPS / own computer
```bash
# install Node.js 18+, then:
node server.js
# point your domain's DNS A-record to the server IP
# (optional) use `pm2 start server.js` to keep it alive after logout
```

## Your public links (after deploying)
- App: `https://your-domain.com/`
- Join a game: `https://your-domain.com/join.html?code=XXXXX`
- Host console: `https://your-domain.com/host.html`

## Checklist before the first paid night
- [ ] Test Host → Create → Join on your phone
- [ ] Verify the Telebirr/CBE numbers in `server.js` (`PAYMENT` constant)
- [ ] Run one free game night, record the winner, post it on TikTok
- [ ] Raise the entry fee from the Host screen when players come back nightly

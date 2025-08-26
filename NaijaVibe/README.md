
# NaijaVibe — Music Download & Streaming Site

A lightweight Node.js + Express + EJS music site with HTML5 streaming, search, artist/genre pages,
and one-click downloads (with counters). Inspired by the layout patterns of Nigerian music blogs
like *JustNaija* — but all original code and styling here.

> ⚠️ **You must only upload/distribute music you have the rights to share.**

## Quick Start

```bash
# 1) Install dependencies
npm install

# 2) Run the app
npm start

# 3) Open in your browser
http://localhost:3000
```

### Add Your Music
Place your `.mp3` files into `public/music/` and cover images into `public/covers/`.
Then either:
- Edit `seed/seed.json` and run once with `node server.js` (it auto-seeds when DB is empty), or
- Use the "Add a Track" button (dev-only simple form at `/admin/new`).

# Crimson — music player

A dark red / black glass-style music web app with YouTube playback, search, discovery, playlists, queue, liked songs, history, keyboard shortcuts, and a video background.

## No API key required

Crimson now starts in **no-key mode** by default. It uses public Invidious-compatible endpoints on the server for search, trending music, and playlist lookup. The player itself uses the official YouTube IFrame Player API.

### Start on Windows

1. Install **Node.js 18 or newer** from https://nodejs.org/ (the LTS version is recommended).
2. Extract `music-platform.zip` to a normal folder, such as `Desktop\\Crimson`.
3. Open that folder.
4. Click the folder address bar, type `cmd`, and press Enter.
5. Run:

   ```bat
   npm start
   ```

6. Wait for `Crimson running at http://localhost:3000 (no-key mode)`.
7. Open **http://localhost:3000** in Chrome or Edge.
8. Keep the Command Prompt window open while using Crimson. Press `Ctrl+C` in that window to stop it.

Do not open `index.html` directly. The app must run through the local Node server.

## Optional: use your own YouTube API key

A key is **not needed**. If you already have a YouTube Data API v3 key, you can optionally use it:

1. Copy `.env.example` to a new file named `.env`.
2. Put your key after `YOUTUBE_API_KEY=` in `.env`.
3. Restart `npm start`.

When a key is configured, Crimson uses the official YouTube Data API for search and trending. Without it, it automatically uses public no-key providers.

## If search or trending stops working

The no-key providers are public community services, not guaranteed infrastructure. They can be temporarily offline, rate-limited, or change their API. Try again later. You can also set your own provider list:

1. Open `.env.example` and copy it to `.env`.
2. Add a comma-separated `INVIDIOUS_INSTANCES` line, for example:

   ```env
   INVIDIOUS_INSTANCES=https://inv.nadeko.net,https://yewtu.be
   ```

3. Restart the app.

The list is tried in order; failed instances are skipped automatically. If every Invidious instance is unreachable, song/video search and discovery also try YouTube's public web search endpoint without a Data API key.

## Features

- YouTube music/video search and playback
- Trending music and discovery
- Background video and artwork display modes
- Queue, shuffle, repeat, seek, volume, mute, and sleep timer
- Liked songs, recently played, playlists, and local library
- Search suggestions and keyboard shortcuts
- Settings and persistent browser storage

## Important limitations

- No-key search depends on public Invidious instances. If all configured instances are unavailable, discovery will temporarily fail; playback of already-known YouTube video IDs may still work.
- Some videos cannot be embedded by their uploader or region. Crimson does not bypass those restrictions.
- YouTube playback may show YouTube ads. Crimson does not remove or bypass ads.
- Lyrics, audio-stream extraction, crossfade, and a real audio visualizer are not provided by the YouTube iframe player.
- Playlists created inside Crimson are stored in this browser's local storage. They do not sync to your YouTube account.
- A public deployment must follow YouTube's terms and developer policies. Use HTTPS when hosting online.

## Project files

- `server.js` — local web server, provider fallback, caching, and API proxy
- `index.html` — app layout
- `src/css/main.css` — styling
- `src/js/app.js` — player, search views, playlists, and local state


## Mobile app (installable PWA)

Crimson includes a responsive mobile layout and PWA install files. Open the deployed HTTPS website on your phone and install it from the browser menu:
- Android: Chrome menu (⋮) → Install app (or Add to Home screen).
- iPhone: open in Safari → Share → Add to Home Screen.

The app shell can open offline, but music search and playback require an internet connection.

## Free Cloudflare Pages deployment

This project includes a Cloudflare Pages Function in `functions/api/` for the `/api/*` endpoints. Deploy it through a Git-connected Pages project so the Functions folder is included; a static drag-and-drop upload alone will not deploy the API.

1. Put the contents of this `Crimson` folder in a GitHub repository.
2. In Cloudflare, open **Workers & Pages → Create → Pages → Connect to Git** and select that repository.
3. Set the root directory to `/` (or the `Crimson` folder if the repository contains a parent folder). Leave the build command empty and set the build output directory to `.`.
4. Deploy. Cloudflare Pages serves the website and deploys the `functions/api/[[path]].js` backend.
5. Open the `*.pages.dev` address on your phone and install Crimson using the steps above.

The Cloudflare API function uses public no-key providers by default. Their availability can vary. The original `npm start` local server remains available for desktop/local use.

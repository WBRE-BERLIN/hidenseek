# Hide+Seek Berlin

A phone web app (PWA) for playing *Jet Lag: The Game – Hide + Seek* (metric edition) on Berlin public transport. Unofficial fan tool; you still need the card game.

- **Shared live map.** Seekers create a game and share a link. Everyone on the link sees the same map, questions, answers and curses within a few seconds.
- **Every question type on the map.** Radar, thermometer, matching, measuring and tentacles shade the areas the hider cannot be in. Photos and curses are logged with the picture attached.
- **Answer help for the hider.** The hider sees the seekers and gets a suggested truthful answer for each question, with a warning when the call is too close to trust. The hider's position never leaves the hider's phone.
- **Stations stay hidden.** U-Bahn, S-Bahn, regional and tram stops are known to the app (for line and name questions) but are not drawn unless you switch them on. Only the hider sees how many stations still fit the answers.
- **Works underground.** The app, the Berlin map (after "Download Berlin map") and all tools work offline; changes are sent when the phone is back online. Position can be set by station name or by pin.
- **Practice against Claude** (optional, needs an Anthropic API key): Claude seeks to test how well a station hides you, or Claude hides and you seek, cards and curses included. You always get a true answer, even when Claude does not reply, and you see how many cards it draws, keeps and plays.
- **Photo checklist.** For every photo question the hider sees what the picture must show and checks it before sending.

## Put it on your web space

You need PHP 8.1+ and (recommended) a MariaDB/MySQL database. No SSH and no build step.

1. Copy `deploy.config.sample.json` to `deploy.config.json` and fill in the FTP and database details. This file is git-ignored: it stays on your computer.
2. Run:

   ```bash
   node tools/deploy.mjs
   ```

The script uploads the app over FTP with TLS, writes `api/config.php` on the server from your settings, and checks that the site answers. Later runs upload only what changed (`--all` uploads everything).

**Changing FTP or database later:** edit `deploy.config.json` and run the command again. The database tables are created automatically on first use.

**Claude modes:** put your key into `anthropic_key`, then run once:

```bash
node tools/deploy.mjs --with-ai
```

This needs PHP and [Composer](https://getcomposer.org) on your computer. It packs the Anthropic PHP SDK, uploads it and unpacks it on the server.

Needs Node 22+ and `curl` (included in macOS, Windows 10+ and Linux).

## On the phones

- Open the link in Safari (iPhone) or Chrome (Android) and allow location.
- **iPhone dot is 1–3 km off?** Settings → Privacy & Security → Location Services → Safari Websites (or the installed app) → turn **Precise Location** on. The app warns when the position is too coarse.
- **Notifications:** on iPhone first use Share → *Add to Home Screen*, open the app from there, then More → Enable notifications.
- A web app cannot track location while the phone is locked or the app is closed. Seekers' dots update while the app is open; the time of the last update is shown.

## Your own card pictures (optional)

The app draws its own cards. If you would rather see pictures of the cards you own, put photos or scans into a folder `custom/cards/` next to `index.html` and deploy again. The folder is git-ignored, so the pictures stay out of the repository.

- `back.jpg` is the card back.
- One file per card front, named after the card: `tb1` … `tb5` (time bonuses, smallest to largest), `veto`, `randomize`, `d1d2`, `d2d3`, `expand`, `duplicate`, `move`, and `c-<curse>` for curses, for example `c-zoologist.jpg`. The curse names are the `id` values in `js/rules.js`.
- `.jpg`, `.png` and `.webp` work. Portrait, about 5:7. Cards without a picture keep the drawn design.

## Development

```bash
npm run dev      # http://localhost:8080, uses a local SQLite file
npm test         # geometry and rules tests
npm run data     # rebuild data/berlin.json from OpenStreetMap (run tools/fetch-osm.sh first)
```

Plain ES modules, no bundler. `js/geo.js` holds the question logic, `js/rules.js` the game data, `api/index.php` the whole backend.

## Things to know

- Places (museums, parks, hospitals …) come from OpenStreetMap and can differ from the map your group uses. Under More → *Places that count* you can switch single places off for everyone.
- Curse texts are short summaries. The printed card wins.
- The German–Polish border used for "international border" is a coarse line.
- Map data © OpenStreetMap contributors, tiles by OpenFreeMap, rendering by MapLibre GL JS.

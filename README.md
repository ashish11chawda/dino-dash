# Dino Dash

Multiplayer endless-runner dino race for the web, installable as a PWA on phones.

- **Rooms**: create a room for 2–10 players, share the 4-letter code or invite link, or list it publicly.
- **Computer players**: the host can add/remove computer dinos (easy / normal / hard), or fill every empty seat automatically at the start. A real player joining a full room bumps a computer player.
- **Play vs computer**: 1–9 computer opponents (or a solo run), fully offline once the app is installed.
- **Rules**: everyone runs the same course; jump cacti and low birds, duck mid-height birds. Last dino standing wins. Rooms keep a win tally.
- **Race mode**: instead of last dino standing, pick a target score (3,000, 5,000 or 10,000, all past the first nightfall so boosts can decide it) when creating a room, in the lobby's race settings, or for a game vs computer. The first dino to reach it wins. A crash doesn't knock you out: you're down for 1.2 s while the pack runs on, then you blink through obstacles for 1 s. The race stays open half a second after the first finish so finishes still on their way over the network count; dinos level on time and score share the place (and the win). Results show finishing times.
- **3D**: the race is rendered in full-resolution 3D (three.js) with soft shadows. Every racer has their own lane, and the camera follows your dino, so the perspective shifts as you run, jump and duck, and the field of view widens as the game speeds up.
- **3D or Classic**: a 3D / Classic switch on the home screen and in the lobby. Classic is the original flat 2D look (one shared track, cacti and birds). 3D is the default. The choice is saved per device, people in the same room can use different looks, and gameplay is identical; in Classic the 3D engine and models are never downloaded.
- **Themes**: the host picks the race's theme when creating a room or in the lobby's race settings, and everyone in the room races in it (games vs computer have their own picker). Themes change only the look and a few sounds; the course, hitboxes and gameplay stay the same, in both 3D and Classic.
  - **Desert**: the sleeping saguaro and the fire-breathing dragon.
  - **Thar**: golden dunes, khejri trees and a hill fort. A camel asleep across the track in a turban (jump its humps) and a peacock with its train streaming behind.
  - **Rann of Kutch**: a white, cracked salt flat with bhunga huts and festival tents, and a big full moon at night. Salt heaps that glint, and a flock of flamingos (one per lane) that honk on the way in.
  - **Delhi**: India Gate, Qutub Minar, the Lotus Temple, blocks of flats with water tanks, autos and street lamps. Striped police barricades with blinking lamps, and a fighter-jet flypast, one jet per lane, trailing saffron, white and green smoke.
  - **Kerala**: a backwater behind the track with houseboats, canoes and Chinese fishing nets, palm groves on the far shore. Felled coconut-palm stumps with coconuts at their feet, and a kingfisher.
  - **Ladakh**: snow peaks, a white monastery on a ridge, chortens and poplars. Mani-stone cairns strung with prayer flags, and a golden eagle.
  - **Mumbai**: the sea and tetrapods, towers across the bay, the Gateway of India, and the Queen's Necklace lit up at night. A dabbawala's handcart of crates and steel tiffins, and a flock of seagulls.
  - **Varanasi**: the ghats with old houses, temple spires and straw umbrellas, rowboats and floating diyas on the river. Stacked matkas with marigold garlands and diyas, and a flight of pigeons.
  - **India mix**: one of the seven Indian themes, picked from the race seed so the whole room gets the same one.
- **Shared obstacles**: everyone faces the same obstacle. A cactus is one saguaro asleep across every lane, head on a pillow, in a nightcap, with an elbow-shaped arm in each lane to jump; a bird is one giant dragon flying across the whole track at head height (duck), low (jump) or overhead.
- **Pick your dino**: 10 avatars built on CC0 animated dinosaurs by Quaternius (T-Rex, Velociraptor, Triceratops, Stegosaurus, Parasaurolophus, Apatosaurus and a cartoon Dino), recolored per avatar. In a room no two people can hold the same dino: the server refuses a taken pick, and a person who takes a computer player's dino swaps it to a free one. All avatars share the same hitboxes, so the choice is purely cosmetic.
- **View your dino**: "View dino" (or a tap on the preview) opens a full-screen stage with your dino. Make it jump, hold duck, or press Dance for a 16-beat routine (grooving, a hop-spin, a shimmy and a roar, or a wave from the cartoon dino) with a little backing beat. Dancing turns the stage into a club: the lights go down, coloured spotlights sweep the floor, a mirror ball drops in and scatters sparkles, and confetti pops in random bursts (and showers down at every spin). In 3D, drag to turn it around; Classic has the same moves in 2D. Theme chips under the stage (every theme but the mix) dress it in a race theme, with that theme's ground obstacle napping nearby and its flyer passing overhead; the choice is saved per device and starts on the theme you last raced in. Keys: Space jump, ↓ duck, D dance, Esc close.
- **Controls**: Space / ↑ / W to jump, ↓ / S to duck (in the air it drops you faster). On phones: tap anywhere or JUMP; hold DUCK.

## Run

```bash
npm install
npm start            # http://localhost:3000   (PORT=xxxx to change)
```

Open it on two devices (or two tabs) to race. For phones on the same Wi-Fi, use `http://<your-computer-ip>:3000`.
PWA install and service workers need **HTTPS** (localhost is exempt), so host it behind TLS for real phones.

### Deploy free on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ashish11chawda/dino-dash)

`render.yaml` sets up a free web service (WebSockets work). Free instances sleep after ~15 idle minutes; the first visit after that takes ~1 minute to wake.

### Getting found on Google

The page ships with a keyword-focused title and description, canonical URL, Open Graph/Twitter preview image,
`VideoGame` structured data, readable how-to-play/FAQ content, `robots.txt` and `sitemap.xml` (both generated with the live URL).
After deploying:

1. Open [Google Search Console](https://search.google.com/search-console), add a **URL prefix** property with your site URL.
2. Choose **HTML tag** verification, copy the `content="..."` value into the `GOOGLE_SITE_VERIFICATION` env var on Render, redeploy, then press Verify.
3. Under **Sitemaps**, submit `sitemap.xml`. Use **URL inspection → Request indexing** on the home page.

A custom domain (set `SITE_URL`) and links from other sites (game directories such as itch.io, Reddit, Product Hunt) matter more for ranking than anything on the page.

### Docker

```bash
docker build -t dino-dash . && docker run -p 3000:3000 dino-dash
```

Any Node host with WebSocket support works (Render, Fly.io, Railway, a VPS behind nginx/Caddy). It is a single process holding rooms in memory, so run one instance.

## How it works

- `public/js/core.js` — the deterministic game core shared by browser and server: seeded course generator, fixed 60 Hz physics, collision, computer-player AI. Same seed ⇒ same course everywhere, so only dino heights go over the network.
- `server/index.js` — static file server + WebSocket rooms (`/ws`). Runs the computer players for online rooms, relays player states at 20 Hz, ranks the results.
- `public/js/app.js` — screens, avatar picker, networking with clock sync, the race session.
- `public/js/render3d.js` — the 3D renderer: lanes, shared sleeping-saguaro and dragon obstacles, scenery, follow camera, HUD, and avatar thumbnails. `public/js/themes3d.js` — the other race themes' palettes, obstacles and scenery. Classic's themes live in `render.js`. `public/js/render.js` is the Classic 2D renderer (also used by `scripts/og-src.html`).
- `public/vendor/three-bundle.js` — three.js r187 plus GLTFLoader/SkeletonUtils, bundled with `npm run vendor` (dev dependencies: `three`, `esbuild`). `public/models/` — the dinosaur models; see `public/models/CREDITS.md` for licences.
- `public/sw.js`, `public/manifest.webmanifest` — PWA. `npm run icons` regenerates the icons.

Each client simulates its own dino and reports its own crash; there is no anti-cheat.

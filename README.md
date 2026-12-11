# Vesselwatch

An e-paper view of the ships passing your stretch of coast, drawn as they would
look from where you stand.

![A busy sea off Tamarack Beach, with pretend traffic](docs/vesselwatch-busy.png)

*Pretend traffic, toned to look like e-paper. The example view is the Pacific
off Tamarack Beach, Carlsbad, California: La Jolla at the far left, Dana Point
and Oceanside on the right.*

Vesselwatch is a small server that turns live ship positions (AIS) into one
800×480 picture in six inks, made for a colour e-paper panel such as the
**Seeed reTerminal E1002**. The frame never moves. Each vessel is drawn as its
kind, facing the way it is heading, with a tag giving its name, kind, distance
and speed. Ships beyond the horizon sink behind it, hull first, as they really do.

## What you are looking at

- **Left to right is compass bearing.** The ring along the top reads it off.
  The middle of the screen faces straight out to sea.
- **Height on the sea is distance.** Marks down the left edge show nautical
  miles. The top of the sea is the true horizon for your eye height: 8.3 nm
  from 50 ft up.
- **Silhouettes tell the kind.** Coloured boxes are a container ship, a red hull
  a tanker, grey a warship, green a fishing boat, a red slash the Coast Guard.
  Sailboats drop their sails when stopped. A wake means under way.
- **Tags** give the name, then kind, distance and speed with direction:
  `EVER LAUREL` / `CARGO SHIP · 17 NM · 17 KN NW`.
- **A red pennant on the horizon** marks a ship you cannot see yet but will
  within ten minutes, on its present course and speed. Nothing else out of
  sight is shown.

![A ship about to rise over the horizon](docs/vesselwatch-about-to-appear.png)

### Where the picture departs from life, on purpose

1. **Width.** The frame can take in more than an eye does (160° here).
2. **Depth.** From a bluff, everything beyond half a mile truly sits within a
   hair of the horizon. Distance is stretched so one mile and four miles are
   visibly apart.
3. **Size.** A ship at the horizon would really be about five pixels long.
   Vessels are drawn far larger than life so their kind can be read.
4. **Land.** Headlands and islands sit at their true bearings but are drawn
   about six times taller than life.

### What it cannot show

Only vessels that broadcast **AIS** appear: all ships, most yachts and working
boats. Kayaks, skiffs and many small fishing boats do not broadcast, and
warships do only when they choose to. Expect a truthful, often empty sea.

## Quick start

You need [Node.js](https://nodejs.org) 22.6 or newer. Nothing else is needed to
try it; there are no keys to get.

```
git clone <this repository>
cd vesselwatch
npm install          # only fetches Wrangler, Cloudflare's deploy tool
npm run preview      # draws four sample scenes into out/
npm run preview -- live    # draws the real traffic right now
npm test
```

Open `out/busy-paper.png` to see the result. To run the server on your own
computer: `npm run dev`, then open http://localhost:8787/screen-paper.png.

## Make it yours

**Every setting is in one file: [`src/config.ts`](src/config.ts).** It is
commented line by line. The five sections, in the order to tackle them:

1. **Where you stand.** Title, time zone, latitude and longitude, eye height in
   feet, the bearing at the centre of the screen and how wide the view is.
2. **What counts as "in sight".** Maximum range, how long before a silent
   vessel is dropped, and the ten-minute "about to appear" rule.
3. **How the scene is drawn.** Range marks, and whether to draw the foreground
   strip (a Southern California bluff; set `foreground: false` for open sea).
4. **The land on your horizon.** Each headland or island is a name and a
   skyline given as bearings and heights. Use `[]` for an empty horizon.
5. **Your shoreline.** A list of points used to hide vessels in harbours or
   behind headlands.

For sections 1 and 5 there is a helper. Give it any point on your coast and it
prints the seaward bearing and the shoreline, ready to paste:

```
npm run coast -- 50.36 -4.14
```

After each change, `npm run preview` shows the result. The same demo traffic is
swung round to fit whatever view you describe:

![The same code pointed at another coast, with no foreground or land](docs/another-coast.png)

If you would rather not publish your exact position, leave a nearby public
place in `config.ts` and set your own as two secrets, which never appear in a
file: `npx wrangler secret put HOME_LATITUDE` and `HOME_LONGITUDE`.

## Put it on a panel

1. **Deploy** to Cloudflare Workers (the free plan is enough):
   ```
   npm run deploy
   ```
   The first time, it opens a browser to sign in. It prints an address like
   `https://vesselwatch.<your-name>.workers.dev`.
2. **Check it** in a browser: `<address>/screen-paper.png` for live traffic,
   `<address>/screen-paper.png?demo=busy` for a full sea, `<address>/health`.
3. **Point the panel at `<address>/screen.png`.** On a reTerminal E1002 with the
   stock firmware: in SenseCraft Seeedash, make a canvas with one Image widget,
   800×480 at 0,0, give it that address, and deploy it to the device.
4. **Set the refresh interval** on the device, 5 to 10 minutes. At 15 knots a
   ship crosses about a tenth of the frame in 10 minutes.

Any display that can fetch a PNG on a timer will work. `/screen.png` uses pure
red, green, blue, yellow, black and white, which Spectra 6 drivers map straight
to their inks. `/screen.html` is a bare page holding the picture, for devices
that show a web page instead.

### About refreshing

Spectra 6 colour panels redraw the **whole screen** on every refresh, with 15
to 20 seconds of flashing; they cannot update one region. So the server keeps
the background identical in every picture, pixel for pixel (a test checks it):
only vessels, tags and the status line differ. Monochrome panels such as the
reTerminal E1001 can redraw regions, but would need this artwork redone in
black and white.

## Where the ship positions come from

[Open Waters AIS](https://openwaters.io/ais/): one web request per picture for
the box of sea around you. It is free for personal, non-commercial use and
needed no key for a box this size when this was written (December 2026). It
gathers AIS from volunteer shore receivers, so coverage depends on who is
listening near you, and it makes no promise of uptime. If it does not answer,
the screen draws an empty sea and says "No ship data just now".

Everything that touches the service is in [`src/ais.ts`](src/ais.ts), about 70
lines. To use another source (a paid feed, or your own AIS receiver), make that
file return the same `Vessel` list and nothing else needs to change.

## How it works

A request comes in; the server fetches the vessels, decides which are in
sight, draws them over a fixed background and returns a PNG. There is no
database, no queue and no runtime dependency.

| File | What it does |
|---|---|
| `src/config.ts` | **Every setting for your view.** |
| `src/index.ts` | The server and its addresses. |
| `src/ais.ts` | Talks to the ship-data service. |
| `src/classify.ts` | AIS type and name → kind of vessel and the word on its tag. |
| `src/view.ts` | Geometry: bearing and distance → screen position; the horizon; the land test. |
| `src/screen/scene.ts` | The fixed background, including `drawForeground()`. |
| `src/screen/ships.ts` | The fourteen silhouettes. |
| `src/screen/compose.ts` | What is in sight, tag and pennant placement, the status line. |
| `src/screen/canvas.ts` | Drawing in six inks: shapes, dot patterns, text. |
| `src/screen/png.ts` | Writes the indexed PNG by hand. |
| `src/demo.ts` | Pretend traffic for previews and tests. |
| `tools/preview-cli.ts` | Draws pictures on your computer. |
| `tools/make-coast.py` | Works out a shoreline and seaward bearing for any coast. |
| `tools/make-fonts.py` | Bakes the lettering into pixel shapes (needs Pillow). |

A few things that may be useful if you change the code:

- **Six inks, by construction.** A pixel is a number 0 to 5. Grey, sand and
  haze are fixed 4×4 patterns of two inks, as in print. Nothing is anti-aliased.
- **No font engine.** A Worker cannot render fonts, so every glyph is baked
  into `fonts.generated.ts` as on/off pixels. Run `npm run fonts` after
  changing a face or size in `tools/make-fonts.py`.
- **Nothing is random.** The same vessels at the same moment give the same
  picture, byte for byte.
- **Visibility.** A vessel is in sight when at least a tenth of its estimated
  height clears the horizon and it is near enough for its size not to be a
  speck. Heights are estimated from length and kind in `classify.ts`.
- **Adding a kind of vessel.** Add it to `VesselClass` and the rules in
  `classify.ts`, then a `case` in `ships.ts`. A silhouette is a dozen lines.

## Tests

`npm test` runs 22 tests. Fifteen check the geometry, the classifier and the
drawing, and hold on any coast. Seven check the example view against real
places (La Jolla Cove, San Diego Bay, Dana Point Harbor) and are skipped, with
a note, once `config.ts` describes somewhere else.

## Limits and honest notes

- The picture is the same day and night.
- The shoreline data is coarse (about half a mile), so a boat moored just
  outside a harbour wall can slip through; `mooredNearShoreNm` catches most.
- The "paper" previews are a guess at how the inks look on a real panel.
- Islands on the horizon are drawn whether or not the day is clear enough to
  see them.

## Credits and licence

Code: MIT, see [LICENSE](LICENSE). Built in conversation with Claude.

- Ship positions: [Open Waters AIS](https://openwaters.io/ais/) and the
  volunteer receiver networks behind it.
- Coastline: [Natural Earth](https://www.naturalearthdata.com), public domain.
- Fonts: Barlow, Playfair Display SC and Crimson Text, each under the SIL Open
  Font License (copies in `fonts/`).

/**
 * Draw the screen on this computer, without deploying anything.
 *
 *   npm run preview              all the pretend scenes (busy, working, quiet, empty)
 *   npm run preview -- busy      one of them
 *   npm run preview -- live      real traffic, fetched now, for the view in src/config.ts
 *   npm run preview -- some.json a saved answer from the data service
 *
 * Writes two pictures per scene into out/:
 *   <name>-device.png   only the six inks: exactly what the panel is sent
 *   <name>-paper.png    the same picture toned to look like e-paper (a guess), for judging
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchVessels, fromOpenWaters } from "../src/ais.ts";
import type { Vessel } from "../src/classify.ts";
import { CONFIG } from "../src/config.ts";
import { DEMOS, demoVessels } from "../src/demo.ts";
import { DEVICE_PALETTE, PAPER_PALETTE } from "../src/screen/canvas.ts";
import { MAX_RANGE_NM, drawScreen, tagLines } from "../src/screen/compose.ts";
import { encodePNG } from "../src/screen/png.ts";
import { DEFAULT_VIEW, HEIGHT, WIDTH, searchBox } from "../src/view.ts";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
mkdirSync(out, { recursive: true });
const args = process.argv.slice(2);

for (const name of args.length ? args : Object.keys(DEMOS)) {
  let now = Date.now();
  let vessels: Vessel[];
  if (name === "live") {
    vessels = await fetchVessels(searchBox(DEFAULT_VIEW, MAX_RANGE_NM + 4));
  } else if (name.endsWith(".json")) {
    vessels = fromOpenWaters(JSON.parse(readFileSync(name, "utf8")));
    now = Math.max(...vessels.map((v) => v.seen));           // draw a saved answer as of when it was saved
  } else if (name in DEMOS) {
    vessels = demoVessels(DEFAULT_VIEW, name, now);
  } else {
    console.error(`"${name}" is not a scene. Try: ${Object.keys(DEMOS).join(", ")}, live, or a .json file.`);
    process.exit(1);
  }

  const { canvas, watch } = drawScreen(DEFAULT_VIEW, vessels, now, { title: CONFIG.title, timeZone: CONFIG.timeZone });
  const stem = basename(name, ".json");
  writeFileSync(join(out, `${stem}-device.png`), await encodePNG(WIDTH, HEIGHT, canvas.pixels, DEVICE_PALETTE));
  writeFileSync(join(out, `${stem}-paper.png`), await encodePNG(WIDTH, HEIGHT, canvas.pixels, PAPER_PALETTE));

  console.log(`${stem}: ${vessels.length} vessels reported, ${watch.shown.length} in sight, ${watch.beyond.filter((b) => b.arriving).length} about to appear  ->  out/${stem}-paper.png`);
  for (const s of [...watch.shown].sort((a, b) => a.rangeNm - b.rangeNm))
    console.log(`    ${tagLines(s).join("  |  ")}   (bearing ${Math.round(s.bearing)}°${s.hidden > 0 ? ", hull-down" : ""})`);
}

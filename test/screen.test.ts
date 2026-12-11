import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fromOpenWaters } from "../src/ais.ts";
import { CONFIG } from "../src/config.ts";
import { DEMOS, demoVessels } from "../src/demo.ts";
import { DEVICE_PALETTE } from "../src/screen/canvas.ts";
import { drawScreen, aboutToAppear, sightings, tagLines } from "../src/screen/compose.ts";
import { encodePNG } from "../src/screen/png.ts";
import { DEFAULT_VIEW as V, HEIGHT, HORIZON_Y, RING_BOTTOM, WIDTH } from "../src/view.ts";
import worker from "../src/index.ts";
import { EXAMPLE_ONLY } from "./shipped.ts";

const OPTIONS = { title: CONFIG.title, timeZone: CONFIG.timeZone };
const NOW = Date.parse("2026-12-10T22:15:00Z");

test("every pixel of every scene is one of the six inks", () => {
  for (const name of Object.keys(DEMOS)) {
    const { canvas } = drawScreen(V, demoVessels(V, name, NOW), NOW, OPTIONS);
    assert.equal(canvas.pixels.length, WIDTH * HEIGHT);
    for (const p of canvas.pixels) assert.ok(p >= 0 && p <= 5);
  }
});

test("the same vessels at the same moment give the same picture, byte for byte", async () => {
  const a = await encodePNG(WIDTH, HEIGHT, drawScreen(V, demoVessels(V, "busy", NOW), NOW, OPTIONS).canvas.pixels, DEVICE_PALETTE);
  const b = await encodePNG(WIDTH, HEIGHT, drawScreen(V, demoVessels(V, "busy", NOW), NOW, OPTIONS).canvas.pixels, DEVICE_PALETTE);
  assert.deepEqual(a, b);
  assert.deepEqual([...a.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(a.length < 60_000, `the picture should be small on the wire, was ${a.length} bytes`);
});

test("the scene itself never changes: with no vessels, only the status line differs an hour apart", () => {
  const a = drawScreen(V, [], NOW, OPTIONS).canvas.pixels;
  const b = drawScreen(V, [], NOW + 3_600_000, OPTIONS).canvas.pixels;
  let changed = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    changed++;
    const x = i % WIDTH, y = Math.floor(i / WIDTH);
    assert.ok(x < 320 && y > RING_BOTTOM + 34 && y < RING_BOTTOM + 60, `a pixel outside the status line changed at ${x},${y}`);
  }
  assert.ok(changed > 0);
});

test("a vessel changes only its own patch of the picture", EXAMPLE_ONLY, () => {
  const empty = drawScreen(V, [], NOW, OPTIONS).canvas.pixels;
  const one = drawScreen(V, demoVessels(V, "quiet", NOW).slice(0, 1), NOW, OPTIONS).canvas.pixels;
  let changed = 0;
  for (let i = 0; i < empty.length; i++) if (empty[i] !== one[i]) changed++;
  assert.ok(changed > 200 && changed < WIDTH * HEIGHT * 0.06, `${changed} pixels changed`);
});

test("the busy demo: everything is in sight and tagged, ships past the horizon sit on it", EXAMPLE_ONLY, () => {
  const { watch } = drawScreen(V, demoVessels(V, "busy", NOW), NOW, OPTIONS);
  assert.equal(watch.shown.length, 8);
  assert.ok(watch.shown.every((s) => s.tagged));
  const laurel = watch.shown.find((s) => s.vessel.name === "EVER LAUREL")!;
  assert.ok(laurel.hidden > 0 && laurel.y === HORIZON_Y);
  assert.deepEqual(tagLines(laurel), ["EVER LAUREL", "CARGO SHIP · 17 NM · 17 KN NW"]);
  const windsong = watch.shown.find((s) => s.vessel.name === "WINDSONG")!;
  assert.equal(windsong.hidden, 0);
  assert.ok(windsong.y > HORIZON_Y + 40);
  assert.equal(windsong.facing, 1, "heading north-west from the south-west: moving left to right");
});

test("what cannot be seen is left out: behind land, too far, too small, stale, outside the frame", EXAMPLE_ONLY, () => {
  const body = JSON.parse(readFileSync(new URL("./fixtures/openwaters-sample.json", import.meta.url), "utf8"));
  const { shown, beyond } = sightings(V, fromOpenWaters(body), NOW);
  const names = shown.map((s) => s.vessel.name).sort();
  assert.deepEqual(names, ["LEGACY", "S/V GCAPTAIN", "US GOVT VESSEL"]);
  assert.ok(beyond.some((b) => b.name === "ALIAGA EXPRESS" && b.why === "horizon"), "29 nm out: over the horizon");
  assert.ok(!shown.some((s) => s.vessel.name === "ADMIRAL HORNBLOBLOWE"), "in San Diego Bay, behind Point Loma");
  assert.ok(!shown.some((s) => s.vessel.name === "TAILWIND"), "in Oceanside Harbor");
  const later = sightings(V, fromOpenWaters(body), NOW + 20 * 60_000);
  assert.deepEqual(later.shown.map((s) => s.vessel.name), ["LEGACY"], "under way and silent for 20 minutes: dropped");
  assert.equal(sightings(V, fromOpenWaters(body), NOW + 45 * 60_000).shown.length, 0, "silent for 45 minutes: all dropped");
});

test("an out-of-sight ship is mentioned only if it will be in sight within ten minutes", EXAMPLE_ONLY, () => {
  const watch = sightings(V, demoVessels(V, "empty", NOW), NOW);
  assert.equal(watch.shown.length, 0);
  assert.deepEqual(watch.beyond.map((b) => [b.name, b.arriving]), [["PACIFIC TRADER", true], ["ALIAGA EXPRESS", false]]);
  assert.deepEqual(aboutToAppear(watch).map((b) => b.name), ["PACIFIC TRADER"], "closing at 18 knots: flagged");
  const flagged = drawScreen(V, demoVessels(V, "empty", NOW), NOW, OPTIONS).canvas.pixels;
  const bare = drawScreen(V, [], NOW, OPTIONS).canvas.pixels;
  let red = 0;
  for (let i = 0; i < bare.length; i++) if (flagged[i] === 2 && bare[i] !== 2) red++;
  assert.ok(red >= 15, "its red pennant is on the picture");
  // Ten minutes on, the same ship is in sight, hull-down, and nothing is flagged.
  const later = sightings(V, demoVessels(V, "empty", NOW), NOW + 10 * 60_000);
  assert.deepEqual(later.shown.map((s) => s.vessel.name), ["PACIFIC TRADER"]);
  assert.ok(later.shown[0].hidden > 0.5);
  assert.equal(aboutToAppear(later).length, 0);
  // Real traffic from 10 December: a ship far over the horizon and barely moving gets no mention.
  const body = JSON.parse(readFileSync(new URL("./fixtures/live-2026-12-10.json", import.meta.url), "utf8"));
  const real = sightings(V, fromOpenWaters(body), Date.parse("2026-12-10T22:32:30Z"));
  assert.ok(real.beyond.some((b) => b.name === "ALIAGA EXPRESS"));
  assert.ok(!aboutToAppear(real).some((b) => b.name === "ALIAGA EXPRESS"), "28 miles out and drifting: not flagged");
});

test("a vessel is carried forward along its course from its last report", EXAMPLE_ONLY, () => {
  const [boat] = demoVessels(V, "quiet", NOW);                           // a sailboat heading 160 at 4.2 kn
  const before = sightings(V, [boat], NOW).shown[0], after = sightings(V, [boat], NOW + 10 * 60_000).shown[0];
  assert.ok(after.bearing < before.bearing, "heading south: it moves left");
});

test("the server answers with a PNG for the panel, and pretend traffic never asks the data service", EXAMPLE_ONLY, async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error("no network in tests"); }) as typeof fetch;
  try {
    const demo = await worker.fetch(new Request("https://x.test/screen.png?demo=busy"), {});
    assert.equal(demo.status, 200);
    assert.equal(demo.headers.get("content-type"), "image/png");
    const list = await (await worker.fetch(new Request("https://x.test/vessels?demo=working"), {})).json() as { inSight: unknown[] };
    assert.equal(list.inSight.length, 7);
    // With the data service unreachable the panel still gets a picture: an empty sea that says so.
    const live = await worker.fetch(new Request("https://x.test/screen.png"), {});
    assert.equal(live.status, 200);
    assert.equal((await worker.fetch(new Request("https://x.test/health"), {})).status, 503);
    assert.equal((await worker.fetch(new Request("https://x.test/nothing"), {})).status, 404);
  } finally { globalThis.fetch = realFetch; }
});

test("the picture is never left to chance", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = [...readdirSync(dir), ...readdirSync(new URL("screen/", dir)).map((f) => `screen/${f}`)].filter((f) => f.endsWith(".ts"));
  for (const f of files) assert.ok(!readFileSync(new URL(f, dir), "utf8").includes("Math.random"), f);
});

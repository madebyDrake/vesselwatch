/**
 * Vesselwatch: the server. One Cloudflare Worker, no storage, no key.
 *
 *   /screen.png         the picture for the panel: 800x480, only the six inks
 *   /screen-paper.png   the same picture toned like real e-paper (a guess), for previews
 *   /screen.html        a bare page holding the picture, for displays that show a web page
 *   /vessels            what is in sight right now, and what is not and why, as JSON
 *   /health             version, and whether the data service is answering
 *
 * Add ?demo=busy (or working, quiet, empty) to any of the first four to see
 * pretend traffic instead of live data.
 *
 * Each request: ask the data service for the vessels in a box of sea, work out
 * which can be seen from where the watcher stands, draw them, send the PNG.
 *
 * A map of the code:
 *   config.ts            every setting for your own view. Start here.
 *   ais.ts               the one file that talks to the ship-data service
 *   classify.ts          AIS type and name -> kind of vessel, and the word on its tag
 *   view.ts              geometry: bearing and distance -> a place on the screen; the horizon
 *   screen/scene.ts      the fixed background
 *   screen/ships.ts      the silhouettes
 *   screen/compose.ts    what is in sight, where tags and pennants go, the status line
 *   screen/canvas.ts     drawing in six inks;  screen/png.ts  writing the PNG
 *   demo.ts              pretend traffic for previews and tests
 */
import { SOURCE_NAME, fetchVessels } from "./ais.ts";
import type { Vessel } from "./classify.ts";
import { CONFIG } from "./config.ts";
import { DEMOS, demoVessels } from "./demo.ts";
import { DEVICE_PALETTE, PAPER_PALETTE } from "./screen/canvas.ts";
import { MAX_RANGE_NM, drawScreen, rangeText, tagLines } from "./screen/compose.ts";
import { encodePNG } from "./screen/png.ts";
import { VERSION, viewFrom, type Env } from "./settings.ts";
import { HEIGHT, WIDTH, searchBox, type ViewConfig } from "./view.ts";

/**
 * The last good answer from the data service. Cloudflare keeps a copy of this
 * server running for a while between requests, and this survives with it. It
 * serves two purposes: two requests seconds apart share one fetch, and a brief
 * outage at the service does not blank the screen.
 */
let lastGood: { vessels: Vessel[]; at: number; box: string } | null = null;
const SHARE_FOR_MS = 45_000;           // requests this close together share one fetch
const FALL_BACK_FOR_MS = 8 * 60_000;   // if the service is down, a list this old is still worth drawing

/** The vessels in the box of sea round the watcher, with a short note in `trouble` if they could not be fetched. */
async function liveVessels(view: ViewConfig, env: Env, now: number): Promise<{ vessels: Vessel[]; trouble?: string }> {
  const box = searchBox(view, MAX_RANGE_NM + 4);
  const kept = lastGood?.box === box.join(",") ? lastGood : null;
  if (kept && now - kept.at < SHARE_FOR_MS) return kept;
  try {
    lastGood = { vessels: await fetchVessels(box, env.OPENWATERS_TOKEN), at: now, box: box.join(",") };
    return lastGood;
  } catch (error) {
    console.log(`ship data: ${error instanceof Error ? error.message : error}`);
    if (kept && now - kept.at < FALL_BACK_FOR_MS) return kept;
    return { vessels: [], trouble: "No ship data just now" };
  }
}

/** A bare web page showing the picture edge to edge, which fetches a fresh one every five minutes. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=800">
<title>Vesselwatch</title><style>html,body{margin:0;background:#fff}img{display:block;width:800px;height:480px}</style></head>
<body><img id="s" src="/screen.png?t=0" width="800" height="480" alt="Vessels in sight">
<script>const q=location.search.replace(/^\\?/,"");const go=()=>{document.getElementById("s").src="/screen.png?"+(q?q+"&":"")+"t="+Date.now()};go();setInterval(go,5*60*1000)</script></body></html>`;

/** Tells browsers and the panel never to reuse an old answer. */
const FRESH = { "cache-control": "no-store" };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const demo = url.searchParams.get("demo");
    const now = Date.now();
    const view = viewFrom(env);

    try {
      if (path === "/" || path === "/screen.html")
        return new Response(PAGE, { headers: { ...FRESH, "content-type": "text/html; charset=utf-8" } });

      if (path === "/health") {
        const live = await liveVessels(view, env, now);
        return Response.json({
          ok: !live.trouble, version: VERSION, source: SOURCE_NAME, vesselsInBox: live.vessels.length,
          token: env.OPENWATERS_TOKEN ? "set" : "not set (not needed)",
          position: env.HOME_LATITUDE && env.HOME_LONGITUDE ? "set as secrets" : "from config.ts",
        }, { status: live.trouble ? 503 : 200, headers: FRESH });
      }

      if (path !== "/screen.png" && path !== "/screen-paper.png" && path !== "/vessels")
        return new Response("Not found", { status: 404 });

      // Pretend traffic if asked for, otherwise the real thing. An unknown demo name gets the busy one.
      const data: { vessels: Vessel[]; trouble?: string } = demo !== null
        ? { vessels: demoVessels(view, demo in DEMOS ? demo : "busy", now) }
        : await liveVessels(view, env, now);
      const { canvas, watch } = drawScreen(view, data.vessels, now, { title: CONFIG.title, timeZone: CONFIG.timeZone, trouble: data.trouble });

      if (path === "/vessels") {
        return Response.json({
          asOf: new Date(now).toISOString(),
          source: demo !== null ? "pretend traffic" : SOURCE_NAME,
          trouble: data.trouble ?? null,
          inSight: watch.shown.map((s) => ({
            name: s.vessel.name, kind: s.kind.word, bearing: Math.round(s.bearing), rangeNm: Math.round(s.rangeNm * 10) / 10,
            knots: s.vessel.sog, course: s.vessel.cog, lengthM: s.vessel.length, hullDown: s.hidden > 0,
            tag: s.tagged ? tagLines(s) : null,
          })).sort((a, b) => a.rangeNm - b.rangeNm),
          outOfSight: watch.beyond.slice(0, 12).map((b) => ({
            name: b.name, kind: b.word, bearing: Math.round(b.bearing), range: rangeText(b.rangeNm), aboutToAppear: b.arriving,
            why: b.why === "horizon" ? "over the horizon" : "too small to see at that distance",
          })),
        }, { headers: FRESH });
      }

      const png = await encodePNG(WIDTH, HEIGHT, canvas.pixels, path === "/screen.png" ? DEVICE_PALETTE : PAPER_PALETTE);
      return new Response(png as unknown as BodyInit, { headers: { ...FRESH, "content-type": "image/png", "content-length": String(png.length) } });
    } catch (error) {
      // If anything goes wrong, answer with an error and never a half-drawn picture: the panel then keeps its last good one.
      console.log(`failed: ${error instanceof Error ? error.stack : error}`);
      return new Response("The screen could not be drawn.", { status: 500 });
    }
  },
};

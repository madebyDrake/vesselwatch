/**
 * The fixed scene: sky, far land, sea, and (optionally) the surf, sand and
 * bluff underfoot, with the bearing ring along the top.
 *
 * Nothing here depends on the time or on any vessel, so every picture the
 * server sends has exactly the same background, pixel for pixel. Only the
 * vessels, their tags and the one status line differ between two pictures.
 *
 * What land stands on the horizon, and where, comes from config.ts. The
 * foreground strip is drawn by drawForeground() below: it is a Southern
 * California bluff, and the place to start if you want your own shore.
 */
import { Canvas, INK, dot, hash, mix, type Paint } from "./canvas.ts";
import {
  BLUFF_Y, HEIGHT, HORIZON_Y, RING_BOTTOM, SAND_Y, SURF_Y, WIDTH,
  xOfBearing, yOfRange, type ViewConfig,
} from "../view.ts";
import { CONFIG } from "../config.ts";

type Skyline = [bearing: number, heightPx: number][];

/** How tall a skyline is at a bearing, in pixels: a straight slope between the two points either side. */
function heightAt(skyline: Skyline, bearing: number): number {
  for (let i = 1; i < skyline.length; i++) {
    const [b0, h0] = skyline[i - 1], [b1, h1] = skyline[i];
    if (bearing >= b0 && bearing <= b1) return h0 + ((h1 - h0) * (bearing - b0)) / (b1 - b0);
  }
  return 0;
}

/**
 * Draws one stretch of land standing on the horizon, column by column: a
 * filled shape with a darker line along its top. `variety` only makes each
 * stretch's ragged edge different from the others'.
 */
function drawLand(c: Canvas, view: ViewConfig, skyline: Skyline, fill: Paint, edge: Paint, variety: number) {
  const left = Math.floor(xOfBearing(view, skyline[0][0])), right = Math.ceil(xOfBearing(view, skyline[skyline.length - 1][0]));
  for (let x = Math.max(0, left); x <= Math.min(WIDTH - 1, right); x++) {
    const bearing = view.centreBearing + ((x + 0.5 - WIDTH / 2) * view.fieldOfView) / WIDTH;
    let height = heightAt(skyline, bearing);
    if (height <= 0) continue;
    if (height > 3) height += hash(Math.floor(x / 3), variety) * 1.6 - 0.8;   // a little raggedness, so hills are not ruled lines
    const top = Math.round(HORIZON_Y - height);
    c.rect(x, top, x + 1, HORIZON_Y, fill);
    c.set(x, top, edge);
  }
}

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
/** Brings any number of degrees into the range 0 to 360 (so 370 becomes 10, and -10 becomes 350). */
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Place names are in an italic face whose gap between words is too tight at this size, so the gap is doubled. */
const spaced = (name: string) => name.replace(/ /g, "  ");
/** Where a place name is centred: at its bearing, but kept clear of the screen's edges. */
const nameX = (view: ViewConfig, bearing: number) => Math.max(30, Math.min(WIDTH - 34, xOfBearing(view, bearing)));

/** The boxes the horizon's place names occupy, so other lettering can keep off them. */
export function landNameBoxes(view: ViewConfig): { x0: number; y0: number; x1: number; y1: number }[] {
  return CONFIG.horizonLand.filter((land) => land.name).map((land) => {
    const half = Canvas.measure(spaced(land.name), "Chart", 1) / 2 + 3, cx = nameX(view, land.nameBearing);
    return { x0: Math.round(cx - half), y0: HORIZON_Y - land.nameLift - 1, x1: Math.round(cx + half), y1: HORIZON_Y - land.nameLift + 17 };
  });
}

/** Draws the whole fixed scene, back to front: sky, land, sea, foreground, then the ring and title on top. */
export function drawScene(view: ViewConfig, title: string): Canvas {
  const c = new Canvas(WIDTH, HEIGHT, INK.WHITE);

  // ---- Sky: paper white, with a wash of blue dots thinning out down from the top,
  //      and a few yellow dots gathering toward the horizon for warmth.
  for (let y = RING_BOTTOM; y < HORIZON_Y; y++) {
    const blue = Math.max(0, (118 - y) / (118 - RING_BOTTOM)) * 0.44;       // 44% of pixels at the top, none below row 118
    const warm = Math.max(0, (y - 136) / (HORIZON_Y - 136)) * 0.2;          // none above row 136, 20% at the horizon
    for (let x = 0; x < WIDTH; x++) {
      if (blue > 0 && dot(x, y, blue)) c.set(x, y, INK.BLUE);
      else if (warm > 0 && dot(x + 2, y + 1, warm)) c.set(x, y, INK.YELLOW);
    }
  }

  // ---- Land on the horizon (config.ts, section 4). Far land is paler and goes down first, so nearer land overlaps it.
  const tones = { far: mix(INK.WHITE, INK.BLUE, 0.25), near: mix(INK.WHITE, INK.BLUE, 0.5) };
  const lands = [...CONFIG.horizonLand].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "far" ? -1 : 1));
  lands.forEach((land, i) => drawLand(c, view, land.skyline, tones[land.tone], INK.BLUE, 11 + i));
  for (const land of lands)
    if (land.name) c.centred(spaced(land.name), nameX(view, land.nameBearing), HORIZON_Y - land.nameLift, "Chart", INK.BLUE, { halo: INK.WHITE, tracking: 1 });

  // ---- Sea: solid blue, textured with rows of short white dashes. Near the horizon the rows are
  //      close together and the dashes tiny; toward the shore the rows spread out and the dashes
  //      lengthen and thicken, which is what gives the water its depth.
  c.rect(0, HORIZON_Y, WIDTH, HEIGHT, INK.BLUE);
  const seaBottom = CONFIG.foreground ? SURF_Y : HEIGHT;
  for (let y = HORIZON_Y + 3, row = 0; y < seaBottom - 2; row++) {
    const near = Math.min(1, (y - HORIZON_Y) / (SURF_Y - HORIZON_Y));       // 0 at the horizon, 1 at the shore
    const dash = 4 + 46 * near * near + 8 * near, gap = dash * (3 - 1.3 * near) + 10, thick = near > 0.6 ? 2 : 1;
    let x = -hash(row, 1) * (dash + gap);                                    // each row starts at a different offset
    for (let i = 0; x < WIDTH; i++) {
      const length = dash * (0.45 + hash(row, i, 2) * 1.1);                  // no two dashes quite the same length
      const nudge = hash(row, i, 3) < 0.3 ? 1 : 0;                           // and some sit a pixel lower
      c.rect(Math.round(x), y + nudge, Math.round(x + length), y + nudge + thick, INK.WHITE);
      x += length + gap * (0.5 + hash(row, i, 4));
    }
    y += Math.round(3 + 8 * near);
  }

  // ---- Distance marks down the left edge of the sea (config.ts, section 3).
  for (const nm of CONFIG.rangeMarksNm) {
    const y = Math.round(yOfRange(view, nm));
    if (y <= HORIZON_Y + 6) continue;                                        // at or past the horizon: nowhere to mark it
    c.rect(0, y, 9, y + 1, INK.WHITE);
    c.text(`${nm === 0.5 ? "½" : nm === 0.25 ? "¼" : nm} NM`, 13, y - 7, "Scale", INK.WHITE, { halo: INK.BLUE });
  }

  if (CONFIG.foreground) drawForeground(c);

  // ---- The bearing ring along the top: a black band with a tick every 2.5 degrees (longer on the
  //      fives and tens), the compass points named in white, and every other ten degrees numbered in yellow.
  c.rect(0, 0, WIDTH, RING_BOTTOM, INK.BLACK);
  const leftEdge = view.centreBearing - view.fieldOfView / 2, rightEdge = leftEdge + view.fieldOfView;
  /** Every bearing across the frame that is a multiple of `step` degrees. */
  const every = (step: number) => {
    const bearings: number[] = [];
    for (let b = Math.ceil(leftEdge / step) * step; b <= rightEdge; b += step) bearings.push(b);
    return bearings;
  };
  for (const b of every(2.5)) {
    const x = Math.round(xOfBearing(view, b));
    const tick = b % 22.5 === 0 ? 0 : b % 10 === 0 ? 7 : b % 5 === 0 ? 4 : 2;   // no tick under a compass point's name
    c.rect(x, RING_BOTTOM - tick, x + 1, RING_BOTTOM, INK.WHITE);
  }
  const named = every(22.5).filter((b) => xOfBearing(view, b) >= 14 && xOfBearing(view, b) <= WIDTH - 14);
  for (const b of named) c.centred(COMPASS[Math.round(wrap(b) / 22.5) % 16], xOfBearing(view, b), 4, "Scale", INK.WHITE, { tracking: 1 });
  for (const b of every(10)) {
    const x = xOfBearing(view, b);
    if (named.some((point) => Math.abs(point - b) < 6) || x < 16 || x > WIDTH - 16) continue;   // too close to a name, or to an edge
    c.centred(`${wrap(b)}°`, x + 2, 2, "Scale", INK.YELLOW);
  }

  // ---- The title, top left.
  c.text(title, 14, RING_BOTTOM + 4, "Title", INK.BLACK, { halo: INK.WHITE, tracking: 1 });
  return c;
}

/**
 * The strip along the bottom: the watcher's own shore. This one is a Southern
 * California bluff: two lines of surf, pale sand, a sandstone edge with ice plant in
 * flower, century plants and three fan palms. It is pure artwork, placed by
 * pixel and not by geography, so redraw it freely for another coast, or turn
 * it off with `foreground: false` in config.ts.
 */
function drawForeground(c: Canvas) {
  // ---- Surf: two wavering lines of white water. Each wanders up and down gently, thickens
  //      in places and breaks off in others. `which` makes the two lines differ.
  const breaker = (y0: number, which: number, weight: number) => {
    for (let x = 0; x < WIDTH; x++) {
      const y = y0 + 2.2 * Math.sin(x / 41 + which) + 1.3 * Math.sin(x / 13 + which * 2);
      const h = weight + (hash(Math.floor(x / 5), which) < 0.35 ? 1 : 0) + (hash(Math.floor(x / 23), which, 9) < 0.25 ? -weight : 0);
      if (h > 0) c.rect(x, Math.round(y), x + 1, Math.round(y) + h, INK.WHITE);
    }
  };
  breaker(SURF_Y + 3, 1.7, 2);
  breaker(SURF_Y + 12, 4.1, 3);
  // ---- The beach: a white line of wash, a band of darker wet sand, then wide pale sand.
  const sand = mix(INK.WHITE, INK.YELLOW, 0.31);
  const wetSand = mix(INK.YELLOW, INK.WHITE, 0.25);
  for (let x = 0; x < WIDTH; x++) {
    const y = Math.round(SAND_Y - 2 + 2.5 * Math.sin(x / 37 + 0.6) + 1.5 * Math.sin(x / 11 + 1));
    c.rect(x, y - 3, x + 1, y, INK.WHITE);
    c.rect(x, y, x + 1, y + 4, wetSand);
    c.rect(x, y + 4, x + 1, HEIGHT, sand);
  }

  // ---- The bluff underfoot: sandstone, made of yellow with a sprinkle of red and white dots.
  //      Its top edge dips in the middle and rises toward both corners to frame the view.
  const sandstone: Paint = (x, y) => (dot(x, y, 0.125) ? INK.RED : dot(x + 1, y + 2, 0.19) ? INK.WHITE : INK.YELLOW);
  const bluffTop = (x: number) => {
    const right = Math.max(0, (x - 520) / 280), left = Math.max(0, (170 - x) / 170);
    return BLUFF_Y + 5 - 24 * right * right - 12 * left * left + 2 * Math.sin(x / 61 + 2) + 1.2 * Math.sin(x / 19);
  };
  for (let x = 0; x < WIDTH; x++) {
    const y = Math.round(bluffTop(x));
    c.rect(x, y, x + 1, HEIGHT, sandstone);
    c.rect(x, y, x + 1, y + 2, INK.BLACK);
  }
  for (let i = 0; i < 90; i++) {                          // rain-cut flutes down the soft face
    const x = Math.floor(hash(i, 51) * WIDTH), y = Math.round(bluffTop(x)) + 2, deep = 4 + Math.floor(hash(i, 52) * 13);
    c.line(x, y, x + (hash(i, 53) < 0.5 ? -1 : 1) * Math.round(deep / 5), Math.min(HEIGHT - 1, y + deep), hash(i, 54) < 0.7 ? INK.BLACK : INK.RED);
  }

  // Ice plant: low green mats draped over the edge, in flower.
  const mats: [number, number][] = [[0, 120], [205, 330], [395, 470], [560, 800]];
  for (const [from, to] of mats) {
    for (let x = from; x < to; x += 5) {
      const y = bluffTop(x), r = 4 + hash(x, 61) * 4, sag = 2 + hash(x, 62) * 7;
      c.disc(x, y + sag, r + 1, INK.BLACK);
      c.disc(x, y + sag - 1, r, INK.GREEN);
    }
    for (let i = 0; i < (to - from) / 4; i++) {
      const x = from + Math.floor(hash(i, from, 63) * (to - from)), y = Math.round(bluffTop(x)) + Math.floor(hash(i, from, 64) * 9);
      if (c.get(Math.min(WIDTH - 1, x), Math.min(HEIGHT - 1, y)) !== INK.GREEN) continue;
      if (hash(i, from, 65) < 0.5) c.rect(x, y, x + 2, y + 2, hash(i, from, 66) < 0.75 ? INK.RED : INK.YELLOW);
      else c.line(x, y, x + 2, y - 2, INK.BLACK);          // the shadow between fingers of leaf
    }
  }

  // Century plants: a rosette of blades, and on some the tall flower mast.
  const agave = (ax: number, size: number, mast: number) => {
    const ay = Math.round(bluffTop(ax)) + 4;
    if (mast > 0) {
      c.rect(ax - 1, ay - mast, ax + 1, ay, INK.BLACK);
      for (let k = 0; k < 5; k++) {                         // flower heads on short arms, up the top of the mast
        const y = ay - mast + 2 + k * 5, reach = 3 + k * 1.5;
        for (const side of [-1, 1]) {
          c.line(ax, y + 2, ax + side * reach, y, INK.BLACK);
          c.rect(ax + side * reach - 1, y - 3, ax + side * reach + 2, y, INK.YELLOW);
          c.rect(ax + side * reach - 1, y, ax + side * reach + 2, y + 1, INK.BLACK);
        }
      }
      c.rect(ax - 1, ay - mast - 3, ax + 2, ay - mast, INK.YELLOW);
    }
    for (const k of [-4, 4, -3, 3, -2, 2, -1, 1, 0]) {
      const angle = (k * 20 * Math.PI) / 180, len = size * (1 - Math.abs(k) * 0.05);
      const tx = ax + Math.sin(angle) * len, ty = ay - Math.cos(angle) * len * 0.9;
      c.polygon([[ax - 3, ay], [ax + 3, ay], [tx, ty]], INK.GREEN);
      c.line(ax - 3, ay, tx, ty, INK.BLACK);
      c.line(ax + 3, ay, tx, ty, INK.BLACK);
    }
  };
  // Four of them: where along the bluff, how big, and how tall a flower mast (0 for none).
  agave(150, 15, 0);
  agave(352, 13, 0);
  agave(498, 17, 58);
  agave(36, 16, 44);

  // Mexican fan palms: a thin leaning trunk and a small round head, with a skirt of dry fronds.
  const palm = (px: number, topY: number, lean: number) => {
    const baseY = Math.round(bluffTop(px)) + 3;
    for (let y = baseY; y >= topY; y--) {
      const t = (baseY - y) / (baseY - topY), x = Math.round(px + lean * t * t);
      c.rect(x - 1, y, x + 2, y + 1, INK.BLACK);
      if (y % 4 === 0 && t < 0.95) c.set(x, y, INK.YELLOW);  // ringed bark
    }
    const hx = px + lean, hy = topY;
    for (const a of [150, 165, 180, 195, 210]) {            // the dry skirt, hanging
      const r = (a * Math.PI) / 180;
      c.line(hx, hy + 2, hx + Math.sin(r) * 9, hy + 2 - Math.cos(r) * 10, INK.BLACK);
      c.line(hx + 1, hy + 2, hx + 1 + Math.sin(r) * 7, hy + 2 - Math.cos(r) * 8, INK.YELLOW);
    }
    for (let a = -125; a <= 125; a += 25) {                 // the fronds: broad green fans, dark underneath
      const r = (a * Math.PI) / 180, len = 21 - Math.abs(a) / 18, droop = Math.abs(a) > 60 ? (Math.abs(a) - 60) / 9 : 0;
      const tx = hx + Math.sin(r) * len, ty = hy - Math.cos(r) * len + droop;
      const nx = Math.cos(r) * 4, ny = Math.sin(r) * 4;
      const mx = hx + Math.sin(r) * len * 0.45, my = hy - Math.cos(r) * len * 0.45;
      c.polygon([[hx, hy], [mx - nx, my - ny], [tx, ty], [mx + nx, my + ny]], INK.GREEN);
      c.line(hx, hy, mx + nx, my + ny + 1, INK.BLACK);
      c.line(mx + nx, my + ny + 1, tx, ty, INK.BLACK);
      c.line(hx, hy, tx, ty, INK.BLACK);
    }
    c.disc(hx + 0.5, hy + 0.5, 2.5, INK.BLACK);
  };
  // Three of them: where the trunk stands, the row its head reaches, and how far it leans.
  palm(688, 368, -6);
  palm(727, 330, 4);
  palm(766, 352, -3);
}

/**
 * Putting the vessels into the scene.
 *
 * Three jobs, top to bottom of this file:
 *   1. sightings()   decides which vessels can be seen and where each sits
 *   2. the tags      works out what each name tag says and finds it a clear spot
 *   3. drawScreen()  paints the fixed scene, each vessel far to near, then tags
 *                    and pennants, and returns the finished picture
 */
import { Canvas, INK, mix, type Paint } from "./canvas.ts";
import { drawScene, landNameBoxes } from "./scene.ts";
import { CONFIG } from "../config.ts";
import { TALLNESS, drawShip, type Box } from "./ships.ts";
import {
  TYPICAL_LENGTH, classify, heightFt, type Kind, type Vessel,
} from "../classify.ts";
import {
  HEIGHT, HORIZON_Y, RING_BOTTOM, SURF_Y, WIDTH, angleDiff, hiddenShare, horizonNm,
  landInTheWay, nmFromShore, sightOf, xOfBearing, yOfRange, type ViewConfig,
} from "../view.ts";

/** Multiply degrees by this to get radians, the unit the sine and cosine functions want. */
const RAD = Math.PI / 180;
/** One minute, in the milliseconds that timestamps count in. */
const MINUTE = 60_000;

// The rules below are set in config.ts, section 2.
/** Nothing farther than this is ever drawn, however tall. */
export const MAX_RANGE_NM = CONFIG.maxRangeNm;
/** A vessel not heard from for this long is dropped. */
const MOVING_STALE_MS = CONFIG.movingStaleMinutes * MINUTE;
const STOPPED_STALE_MS = CONFIG.stoppedStaleMinutes * MINUTE;
/** Most vessels drawn, tags written and pennants flown in one picture. */
const MAX_SHOWN = CONFIG.maxVessels;
const MAX_TAGS = CONFIG.maxTags;
const MAX_PENNANTS = CONFIG.maxPennants;
/** How far ahead to look for a ship about to come into sight. */
export const ARRIVING_MS = CONFIG.arrivingMinutes * MINUTE;

/** One vessel that can be seen, and everything needed to draw it. */
export interface Sighting {
  vessel: Vessel;
  kind: Kind;
  /** Compass bearing from the watcher, and distance in nautical miles. */
  bearing: number;
  rangeNm: number;
  /** Its length in metres: its own if it sent one, otherwise typical for its kind. */
  lengthM: number;
  /** Under way (half a knot or more). */
  moving: boolean;
  /** Where on the screen: x of the middle of the hull, and the row of its waterline. */
  x: number;
  y: number;
  /** How long to draw it, in pixels. */
  lengthPx: number;
  /** Which way its bow points on screen: 1 for right, -1 for left. */
  facing: 1 | -1;
  /** How much of its height is hidden behind the horizon, from 0 to 1. */
  hidden: number;
  /** Set once a name tag has been placed for it. */
  tagged?: boolean;
}

/** A vessel inside the frame that cannot be seen. */
export interface OutOfSight {
  name: string;
  word: string;
  bearing: number;
  rangeNm: number;
  lengthM: number;
  /** Why not: it is over the horizon, or it is too small to make out at that distance. */
  why: "horizon" | "small";
  /** True if, holding its course and speed, it will be in sight within the time set in config.ts. Only these get a pennant. */
  arriving: boolean;
}

export interface Watch {
  shown: Sighting[];
  /** Nearest first. */
  beyond: OutOfSight[];
}

/**
 * Where a vessel is at `when`: its last reported position moved along its
 * course at its speed for the time since. A vessel that has gone quiet is not
 * carried on blindly for longer than the limit set for moving vessels.
 */
function positionAt(v: Vessel, now: number, lookAheadMs = 0): [latitude: number, longitude: number] {
  if (v.sog === null || v.sog < 0.5 || v.cog === null) return [v.latitude, v.longitude];
  const hours = (Math.max(0, Math.min(now - v.seen, MOVING_STALE_MS)) + lookAheadMs) / 3_600_000;
  const nm = v.sog * hours;
  return [v.latitude + (nm * Math.cos(v.cog * RAD)) / 60,
          v.longitude + (nm * Math.sin(v.cog * RAD)) / (60 * Math.cos(v.latitude * RAD))];
}

/** Sorts every reported vessel into "in sight" (with where to draw it) and "inside the frame but out of sight". */
export function sightings(view: ViewConfig, vessels: Vessel[], now: number): Watch {
  const horizon = horizonNm(view.eyeHeightFt);
  const halfFrame = view.fieldOfView / 2;
  const offCentre = (bearing: number) => Math.abs(angleDiff(bearing, view.centreBearing));
  const shown: Sighting[] = [];
  const beyond: OutOfSight[] = [];
  const counted = new Set<number>();

  for (const v of vessels) {
    // Skip a vessel listed twice, and one not heard from for too long.
    if (counted.has(v.mmsi)) continue;
    counted.add(v.mmsi);
    const moving = (v.sog ?? 0) >= 0.5;
    if (now - v.seen > (moving ? MOVING_STALE_MS : STOPPED_STALE_MS)) continue;

    // Where is it now, as seen from here?
    const [lat, lon] = positionAt(v, now);
    const { bearing, rangeNm } = sightOf(view, lat, lon);
    if (offCentre(bearing) > halfFrame + 4) continue;                // outside the frame (4 degrees of grace for a bow poking in)
    if (rangeNm < 0.08 || rangeNm > 60) continue;                    // on the beach, or far beyond anything drawn
    if (landInTheWay(view, lat, lon)) continue;                      // in a harbour, or behind a headland
    // Stopped and hugging a distant shore means on a mooring. Close to home, a boat at anchor is still shown.
    if (!moving && rangeNm > 3 && nmFromShore(view, lat, lon) < CONFIG.mooredNearShoreNm) continue;

    // What is it, and how big?
    const kind = classify(v);
    const lengthM = v.length && v.length > 2 && v.length < 460 ? v.length : TYPICAL_LENGTH[kind.cls];
    const tall = heightFt(kind.cls, lengthM);
    const hidden = hiddenShare(view, rangeNm, tall);

    // Can it be seen at a given distance? Three tests: at least a tenth of it clears the horizon;
    // it is not a mere speck (a vessel is lost to the eye past about 1.6 nm for every metre of length);
    // and it is within the farthest distance ever drawn.
    const inSight = (atNm: number) => hiddenShare(view, atNm, tall) < 0.9 && atNm <= lengthM * 1.6 && atNm <= MAX_RANGE_NM;

    if (!inSight(rangeNm)) {
      // Out of sight. Note it only if it is inside the frame and either moving or a sizeable ship.
      if (offCentre(bearing) <= halfFrame && (moving || lengthM >= 40)) {
        // Will it be in sight a few minutes from now, holding its course and speed?
        let arriving = false;
        if (ARRIVING_MS > 0 && moving && v.cog !== null) {
          const [latSoon, lonSoon] = positionAt(v, now, ARRIVING_MS);
          const soon = sightOf(view, latSoon, lonSoon);
          arriving = inSight(soon.rangeNm) && offCentre(soon.bearing) <= halfFrame && !landInTheWay(view, latSoon, lonSoon);
        }
        const why = hidden >= 0.9 || rangeNm > MAX_RANGE_NM ? "horizon" : "small";
        beyond.push({ name: v.name ?? kind.word, word: kind.word, bearing, rangeNm, lengthM, why, arriving });
      }
      continue;
    }

    // In sight. Which way does its bow point across the frame, and how much of its side do we see?
    // A vessel crossing shows its full length; one heading straight toward or away looks shorter.
    // With no heading to go on, it faces left or right by the last digit of its identity number.
    const pointing = v.heading ?? (moving ? v.cog : null);
    let facing: 1 | -1 = v.mmsi % 2 ? 1 : -1, sideShowing = 1;
    if (pointing !== null) {
      const crossing = Math.sin((pointing - bearing) * RAD);        // 1 crossing left to right, -1 right to left, 0 end-on
      facing = crossing >= 0 ? 1 : -1;
      sideShowing = 0.58 + 0.42 * Math.abs(crossing);
    }

    // How long to draw it. Bigger for a bigger vessel and for a nearer one, but far more gently
    // than in life, where a ship at the horizon would be five pixels long.
    const size = 34 * (lengthM / 10) ** 0.36 * (horizon / Math.max(0.5, rangeNm)) ** 0.2;
    const lengthPx = Math.round(Math.max(22, Math.min(kind.cls === "small" ? 34 : 150, size)) * sideShowing);

    shown.push({
      vessel: v, kind, bearing, rangeNm, lengthM, moving, lengthPx, facing, hidden,
      x: Math.round(xOfBearing(view, bearing)), y: Math.round(yOfRange(view, rangeNm)),
    });
  }

  // If the sea is crowded, keep the biggest and nearest.
  const prominence = (s: Sighting) => s.lengthPx / (1 + s.rangeNm / 8);
  shown.sort((a, b) => prominence(b) - prominence(a));
  shown.length = Math.min(shown.length, MAX_SHOWN);
  beyond.sort((a, b) => a.rangeNm - b.rangeNm);
  return { shown, beyond };
}

// ------------------------------------------------------------- what a tag says

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
/** The nearest of the eight compass points to a bearing: 310 degrees is "NW". */
export function compassPoint(degrees: number): string {
  return COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

/** A distance for display: one decimal place under 10 miles ("2.3 NM"), whole miles beyond ("17 NM"). */
export function rangeText(nm: number): string {
  return nm < 10 ? `${nm.toFixed(1)} NM` : `${Math.round(nm)} NM`;
}

/** What the vessel is doing: "12 KN NW", or "STOPPED", or "AT ANCHOR" if its crew say so. */
function motionText(s: Sighting): string {
  const v = s.vessel;
  if (!s.moving) return v.navStatus === 1 ? "AT ANCHOR" : "STOPPED";
  const knots = `${Math.round(v.sog ?? 0)} KN`;
  const course = v.cog ?? v.heading;
  return course === null ? knots : `${knots} ${compassPoint(course)}`;
}

/**
 * The two lines on a tag. With a name: the name, then kind, distance and
 * motion. Without one: the kind takes the top line.
 */
export function tagLines(s: Sighting): [string, string] {
  const word = s.kind.word.toUpperCase();
  const tail = `${rangeText(s.rangeNm)} · ${motionText(s)}`;
  return s.vessel.name ? [s.vessel.name, `${word} · ${tail}`] : [word, tail];
}

/** The colour of the stripe down a tag's left edge, by kind. Any kind not listed gets yellow. */
const GREY = mix(INK.WHITE, INK.BLACK, 0.5);
const STRIPE: Partial<Record<Kind["cls"], Paint>> = {
  cargo: INK.BLACK, tanker: INK.RED, cruise: INK.BLUE, passenger: INK.BLUE,
  sail: INK.GREEN, yacht: INK.GREEN, warship: GREY, patrol: GREY, small: GREY,
};

/** Shortens text with "…" until it fits a width. */
function fitted(text: string, font: "Name" | "Meta" | "Scale", width: number, tracking: number): string {
  if (Canvas.measure(text, font, tracking) <= width) return text;
  let cut = text;
  while (cut.length > 1 && Canvas.measure(cut + "…", font, tracking) > width) cut = cut.slice(0, -1);
  return cut.trimEnd() + "…";
}

// ------------------------------------------------------------- where a tag goes

/** A straight line on the screen, from (x0, y0) to (x1, y1). */
type Line = [x0: number, y0: number, x1: number, y1: number];

/** Do two boxes overlap, or come within `gap` pixels of each other? */
const overlap = (a: Box, b: Box, gap = 0) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

/** Does a line pass through a box, or within `gap` pixels of it? Checked by walking along the line two pixels at a time. */
function lineTouches([x0, y0, x1, y1]: Line, box: Box, gap: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps, y = y0 + ((y1 - y0) * i) / steps;
    if (x > box.x0 - gap && x < box.x1 + gap && y > box.y0 - gap && y < box.y1 + gap) return true;
  }
  return false;
}

/** Every tag is this tall, and its text is shortened to fit this width. */
const TAG_HEIGHT = 35, TAG_MAX_TEXT = 240;

interface Tag {
  box: Box;
  lines: [string, string];
  s: Sighting;
  /** The box the vessel's drawing covers. */
  ship: Box;
  /** The thin line joining the tag to its vessel. */
  leader: Line;
}

/** The leader for a tag: from the tag's nearest edge to just above the vessel (or just below, for a tag underneath). */
function leaderOf(box: Box, ship: Box): Line {
  const above = box.y1 <= ship.y0;
  const shipX = Math.round((ship.x0 + ship.x1) / 2), shipY = above ? ship.y0 - 2 : ship.y1 + 2;
  const tagX = Math.max(box.x0 + 6, Math.min(box.x1 - 6, shipX)), tagY = above ? box.y1 : box.y0;
  return [tagX, tagY, shipX, shipY];
}

/**
 * Finds each tag a place. Biggest vessels choose first. Each tries a set of
 * spots above its vessel, nearest first, then a few below, and takes the one
 * with the shortest leader that covers no vessel, no other tag and none of
 * the `keepOut` boxes, and whose leader crosses no tag. A vessel with nowhere
 * to put a tag is drawn without one.
 */
function placeTags(shown: Sighting[], ships: Map<Sighting, Box>, keepOut: Box[]): Tag[] {
  const tags: Tag[] = [];
  for (const s of [...shown].sort((a, b) => b.lengthPx - a.lengthPx)) {
    if (tags.length >= MAX_TAGS) break;
    const ship = ships.get(s)!;
    const [name, detail] = tagLines(s);
    const lines: [string, string] = [fitted(name, "Name", TAG_MAX_TEXT, 0), fitted(detail, "Meta", TAG_MAX_TEXT, 1)];
    const width = Math.ceil(Math.max(Canvas.measure(lines[0], "Name"), Canvas.measure(lines[1], "Meta", 1))) + 17;
    const shipX = (ship.x0 + ship.x1) / 2;

    // The spots to try: [left edge, top edge, penalty]. Sideways shifts are in tag-widths.
    const spots: [number, number, number][] = [];
    for (const up of [9, 20, 34, 50, 68, 88, 110, 134])
      for (const shift of [0, -0.3, 0.3, -0.6, 0.6, -0.95, 0.95, -1.3, 1.3]) spots.push([shipX + shift * width - width / 2, ship.y0 - up - TAG_HEIGHT, 0]);
    for (const down of [9, 24])
      for (const shift of [0, -0.4, 0.4, -0.9, 0.9]) spots.push([shipX + shift * width - width / 2, ship.y1 + down, 45]);

    let best: Tag | null = null, bestScore = Infinity;       // lowest score wins
    for (const [left, top, penalty] of spots) {
      const x0 = Math.round(Math.max(4, Math.min(WIDTH - 6 - width, left))), y0 = Math.round(top);
      const box: Box = { x0, y0, x1: x0 + width, y1: y0 + TAG_HEIGHT };
      const leader = leaderOf(box, ship);
      const others = [...ships].filter(([other]) => other !== s).map(([, covered]) => covered);

      const offScreen = box.y0 < RING_BOTTOM + 4 || box.y1 > SURF_Y - 2;
      const coversSomething = overlap(box, ship, 3) || keepOut.some((k) => overlap(box, k, 2)) || others.some((o) => overlap(box, o, 2));
      const clashesWithTag = tags.some((t) => overlap(box, t.box, 5) || lineTouches(t.leader, box, 3) || lineTouches(leader, t.box, 3));
      if (offScreen || coversSomething || clashesWithTag) continue;

      // Score: the leader's length, a little for sitting off-centre, the spot's own penalty,
      // and a lot for each other vessel the leader passes over (allowed, but not liked).
      const score = penalty + Math.hypot(leader[2] - leader[0], leader[3] - leader[1])
        + 0.25 * Math.abs((box.x0 + box.x1) / 2 - shipX)
        + 60 * others.filter((o) => lineTouches(leader, o, 1)).length;
      if (score < bestScore) { bestScore = score; best = { box, lines, s, ship, leader }; }
    }
    if (best) { tags.push(best); s.tagged = true; }
  }
  return tags;
}

/** The leader: a black line with a white edge either side so it shows on sea and sky alike, ending in a small square. */
function drawLeader(c: Canvas, { leader: [tagX, tagY, shipX, shipY] }: Tag) {
  for (const nudge of [-1, 1]) c.line(tagX + nudge, tagY, shipX + nudge, shipY, INK.WHITE);
  c.line(tagX, tagY, shipX, shipY, INK.BLACK);
  c.rect(shipX - 1, shipY - 1, shipX + 2, shipY + 2, INK.BLACK);
}

/** The tag itself: a white card with a black edge and shadow, a coloured stripe, and two lines of text. */
function drawTag(c: Canvas, { box, lines, s }: Tag) {
  c.rect(box.x0 + 2, box.y0 + 2, box.x1 + 2, box.y1 + 2, INK.BLACK);          // the shadow
  c.rect(box.x0, box.y0, box.x1, box.y1, INK.WHITE);
  c.frame(box.x0, box.y0, box.x1, box.y1, INK.BLACK);
  c.rect(box.x0 + 1, box.y0 + 1, box.x0 + 6, box.y1 - 1, STRIPE[s.kind.cls] ?? INK.YELLOW);
  c.rect(box.x0 + 6, box.y0 + 1, box.x0 + 7, box.y1 - 1, INK.BLACK);
  c.text(lines[0], box.x0 + 11, box.y0 + 1, "Name", INK.BLACK);
  c.text(lines[1], box.x0 + 11, box.y0 + 19, "Meta", INK.BLACK, { tracking: 1 });
}

// ------------------------------------------------------------- pennants

/**
 * The only out-of-sight vessels the screen mentions: those that will come
 * into sight soon on their present course and speed (config.ts sets how
 * soon). Everything else out of sight is left off the picture entirely.
 */
export function aboutToAppear(watch: Watch): OutOfSight[] {
  return watch.beyond.filter((b) => b.arriving).slice(0, MAX_PENNANTS);
}

/**
 * A ship about to come into sight cannot be seen yet, so it gets no
 * silhouette: only a small red pennant on the horizon at its bearing, with
 * its name and distance beside it, or above it if there is no room beside.
 * `taken` lists boxes nothing may cover; `wordsAvoid` lists boxes only the
 * words must keep off. Returns how many pennants found room.
 */
function drawPennants(c: Canvas, view: ViewConfig, list: OutOfSight[], taken: Box[], wordsAvoid: Box[]): number {
  let drawn = 0;
  for (const b of list) {
    const x = Math.round(xOfBearing(view, b.bearing));
    if (x < 6 || x > WIDTH - 12) continue;
    const staff: Box = { x0: x - 3, y0: HORIZON_Y - 17, x1: x + 10, y1: HORIZON_Y };
    if (taken.some((t) => overlap(staff, t, 1))) continue;

    const text = fitted(`${b.name} · ${Math.round(b.rangeNm)} NM`, "Scale", 190, 1);
    const width = Math.ceil(Canvas.measure(text, "Scale", 1));
    // Where the words might go: right of the pennant, left of it, then rows above, each tried at three sideways shifts.
    const spots: [number, number][] = [[x + 13, HORIZON_Y - 21], [x - width - 6, HORIZON_Y - 21]];
    for (const lift of [34, 50, 66, 82, 98])
      for (const shift of [-0.5, -0.1, -0.9]) spots.push([x + shift * width, HORIZON_Y - lift]);

    for (const [left, top] of spots) {
      const x0 = Math.round(left);
      const words: Box = { x0: x0 - 2, y0: top + 1, x1: x0 + width + 2, y1: top + 16 };
      if (x0 < 4 || x0 + width > WIDTH - 4 || [...taken, ...wordsAvoid].some((t) => overlap(words, t, 2))) continue;

      c.rect(x - 1, HORIZON_Y - 16, x + 2, HORIZON_Y, INK.WHITE);             // the staff, with a white edge
      c.rect(x, HORIZON_Y - 16, x + 1, HORIZON_Y, INK.BLACK);
      c.polygon([[x + 1, HORIZON_Y - 17], [x + 9, HORIZON_Y - 13.5], [x + 1, HORIZON_Y - 10]], INK.RED);
      // Words set above the pennant are tied to it with a thin line.
      if (top < HORIZON_Y - 30) c.line(Math.max(x0 + 4, Math.min(x0 + width - 4, x)), top + 17, x, HORIZON_Y - 19, INK.BLACK);
      c.text(text, x0, top, "Scale", INK.BLACK, { halo: INK.WHITE, tracking: 1 });
      taken.push(staff, words);
      drawn++;
      break;
    }
  }
  return drawn;
}

// ------------------------------------------------------------- the screen

export interface ScreenOptions {
  /** The title in the corner. */
  title: string;
  timeZone: string;
  /** A short note shown instead of the count when the ship data could not be fetched. */
  trouble?: string;
}

/**
 * The fixed scene never changes, so it is drawn once and kept. Each picture
 * starts from a copy of it.
 */
const keptScenes = new Map<string, Uint8Array>();
function sceneFor(view: ViewConfig, title: string): Canvas {
  const key = JSON.stringify([view, title]);
  if (!keptScenes.has(key)) keptScenes.set(key, drawScene(view, title).pixels);
  return new Canvas(WIDTH, HEIGHT, INK.WHITE, keptScenes.get(key));
}

/** The line under the title: "3 vessels in sight · 1 about to appear · Thu 2:15 PM". */
export function statusLine(watch: Watch, pennants: number, now: number, timeZone: string, trouble?: string): string {
  const clock = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(now)).replace(",", "").replace(/\s?([AP])M/, (_, half) => ` ${half}M`);
  if (trouble) return `${trouble} · ${clock}`;
  const n = watch.shown.length;
  const count = n === 0 ? "No vessels in sight" : n === 1 ? "1 vessel in sight" : `${n} vessels in sight`;
  return `${count}${pennants ? ` · ${pennants} about to appear` : ""} · ${clock}`;
}

/** Draws the whole screen for a list of vessels at a moment in time. */
export function drawScreen(view: ViewConfig, vessels: Vessel[], now: number, options: ScreenOptions): { canvas: Canvas; watch: Watch } {
  const c = sceneFor(view, options.title);
  const watch = sightings(view, vessels, now);
  const arriving = aboutToAppear(watch);

  // Keep the title corner clear. The status line is written last, once it is known how many
  // pennants found room, so this reserves space for the longest it could be.
  const longest = statusLine(watch, arriving.length, now, options.timeZone, options.trouble);
  const titleCorner: Box = { x0: 0, y0: RING_BOTTOM, y1: RING_BOTTOM + 60,
                             x1: 22 + Math.max(Canvas.measure(options.title, "Title", 1), Canvas.measure(longest, "Sub")) };

  // Vessels, far to near, so a close boat passes in front of a distant ship.
  const ships = new Map<Sighting, Box>();
  for (const s of [...watch.shown].sort((a, b) => b.rangeNm - a.rangeNm)) {
    ships.set(s, drawShip(c, {
      cls: s.kind.cls, cx: s.x, lengthPx: s.lengthPx, facing: s.facing,
      seed: s.vessel.mmsi, moving: s.moving, speed: s.vessel.sog ?? 0,
      // A ship past the horizon sits on the horizon row, with its lower part sunk out of view.
      waterY: s.hidden > 0 ? HORIZON_Y : s.y,
      sunkPx: Math.round(s.hidden * TALLNESS[s.kind.cls] * s.lengthPx),
    }));
  }

  // Tags: every leader first, then every card, so no leader is drawn across a card.
  const tags = placeTags(watch.shown, ships, [titleCorner]);
  for (const tag of tags) drawLeader(c, tag);
  for (const tag of tags) drawTag(c, tag);

  const flown = drawPennants(c, view, arriving, [titleCorner, ...ships.values(), ...tags.map((t) => t.box)], landNameBoxes(view));
  c.text(statusLine(watch, flown, now, options.timeZone, options.trouble), 15, RING_BOTTOM + 38, "Sub", INK.BLACK, { halo: INK.WHITE });
  return { canvas: c, watch };
}

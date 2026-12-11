/**
 * The view: where the watcher stands, which way the frame faces, and how a
 * position at sea becomes a place on the screen.
 *
 * The frame never moves. Bearings run left to right across it, evenly, and
 * distance runs from the bottom of the sea (close in) up to the horizon. Two
 * honest distortions, both stated here once:
 *
 *  1. WIDTH. The frame can take in more than an eye does at once (160 degrees
 *     in the shipped settings). Bearing is spread evenly across it.
 *  2. DEPTH. From a bluff, everything beyond half a mile really sits within a
 *     hair of the horizon. Distance is stretched, so that each doubling of it
 *     takes a similar step up the screen, and a boat one mile out and a boat
 *     four miles out are visibly apart. The horizon is
 *     where it truly is for the eye height (8.3 nautical miles from 50 ft). Ships
 *     past it sink behind it, hull first, as they really do.
 *
 * The numbers that describe a particular view are in config.ts. This file is
 * the geometry, and should not need editing to move the screen elsewhere.
 */

import { CONFIG } from "./config.ts";

export interface ViewConfig {
  /** Where the watcher stands. */
  latitude: number;
  longitude: number;
  /** Eye height above the sea, feet. */
  eyeHeightFt: number;
  /** Compass bearing at the middle of the frame: straight out to sea, square to the coast. */
  centreBearing: number;
  /** Degrees taken in, edge to edge. */
  fieldOfView: number;
}

/** The view as set in config.ts. */
export const DEFAULT_VIEW: ViewConfig = {
  latitude: CONFIG.latitude,
  longitude: CONFIG.longitude,
  eyeHeightFt: CONFIG.eyeHeightFt,
  centreBearing: CONFIG.centreBearing,
  fieldOfView: CONFIG.fieldOfView,
};

// ------------------------------------------------------------- the screen
// Sizes and rows, in pixels. The panel is 800 wide and 480 tall; row 0 is the top.

export const WIDTH = 800;
export const HEIGHT = 480;
/** The bearing ring fills the rows above this one. */
export const RING_BOTTOM = 22;
/** The row where sky meets sea. */
export const HORIZON_Y = 178;
/** The nearest water shown is NEAR_NM away, and a boat there floats on row NEAR_Y. */
export const NEAR_NM = 0.25;
export const NEAR_Y = 410;
/** The rows where the surf, the sand and the bluff begin (when the foreground is drawn). */
export const SURF_Y = 418;
export const SAND_Y = 440;
export const BLUFF_Y = 455;

/** How strongly far water is squeezed toward the horizon. 1 spaces each doubling of distance evenly; more squeezes harder. */
const DEPTH_SQUEEZE = 1.2;

// ------------------------------------------------------------- geometry

/** Multiply degrees by this to get radians, the unit the sine and cosine functions want. */
const RAD = Math.PI / 180;

/**
 * How far away the sea horizon is, in nautical miles, for an eye (or a mast
 * top) this many feet above the water. This is the standard navigator's rule,
 * which allows for the air bending light slightly round the curve of the Earth.
 */
export function horizonNm(heightFt: number): number {
  return 1.17 * Math.sqrt(Math.max(0, heightFt));
}

/**
 * How many nautical miles east and north of the watcher a position is. It
 * treats this patch of the Earth as flat, which is accurate enough within 60 nm.
 */
export function offsetNm(view: ViewConfig, lat: number, lon: number): [east: number, north: number] {
  return [(lon - view.longitude) * 60 * Math.cos(view.latitude * RAD), (lat - view.latitude) * 60];
}

/** The compass bearing and distance from the watcher to a position. */
export function sightOf(view: ViewConfig, lat: number, lon: number): { bearing: number; rangeNm: number } {
  const [east, north] = offsetNm(view, lat, lon);
  return { rangeNm: Math.hypot(east, north), bearing: (Math.atan2(east, north) / RAD + 360) % 360 };
}

/** How many degrees bearing `a` is clockwise of bearing `b`, from -180 to 180. (So 350 is 20 degrees before 10.) */
export function angleDiff(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

/** Where across the screen a compass bearing falls. */
export function xOfBearing(view: ViewConfig, bearing: number): number {
  return WIDTH / 2 + (angleDiff(bearing, view.centreBearing) * WIDTH) / view.fieldOfView;
}

/**
 * Which row the sea surface is on at a given distance. Each doubling of
 * distance moves up the screen by a similar step, a little less each time,
 * until the horizon. Anything at or past the horizon is on the horizon row.
 */
export function yOfRange(view: ViewConfig, rangeNm: number): number {
  const horizon = horizonNm(view.eyeHeightFt);
  if (rangeNm >= horizon) return HORIZON_Y;
  // 0 at the horizon, 1 at the nearest water shown.
  const nearness = Math.log(horizon / Math.max(NEAR_NM, rangeNm)) / Math.log(horizon / NEAR_NM);
  return HORIZON_Y + (NEAR_Y - HORIZON_Y) * nearness ** DEPTH_SQUEEZE;
}

/**
 * How much of something `heightFt` tall is hidden behind the horizon at a
 * distance: 0 when all of it shows, 1 when it is gone. A ship past your
 * horizon is hidden up to the height whose own horizon just reaches back to yours.
 */
export function hiddenShare(view: ViewConfig, rangeNm: number, heightFt: number): number {
  const pastHorizon = rangeNm - horizonNm(view.eyeHeightFt);
  if (pastHorizon <= 0) return 0;
  const hiddenFt = (pastHorizon / 1.17) ** 2;
  return Math.min(1, hiddenFt / Math.max(1, heightFt));
}

// ------------------------------------------------------------- the land

type Point = [east: number, north: number];

/** The shore from config.ts as a chain of straight stretches, each end measured in nautical miles from the watcher. */
function shoreStretches(view: ViewConfig): [Point, Point][] {
  const points = CONFIG.coast.map(([lat, lon]) => offsetNm(view, lat, lon));
  return points.slice(1).map((point, i) => [points[i], point]);
}

/** Which side of the line from `a` to `b` the point `p` lies on: positive one side, negative the other. */
const side = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** Two stretches cross when each one's ends lie on opposite sides of the other. */
const cross = (a: Point, b: Point, c: Point, d: Point) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

/** True when the straight line from the watcher to a position crosses the shore: something is in the way. */
export function landInTheWay(view: ViewConfig, lat: number, lon: number): boolean {
  // Start the line a third of a mile out to sea, so the watcher's own shore never counts.
  const start: Point = [0.35 * Math.sin(view.centreBearing * RAD), 0.35 * Math.cos(view.centreBearing * RAD)];
  const target = offsetNm(view, lat, lon);
  return shoreStretches(view).some(([from, to]) => cross(start, target, from, to));
}

/** How many nautical miles a position is from the nearest part of the shore. */
export function nmFromShore(view: ViewConfig, lat: number, lon: number): number {
  const [e, n] = offsetNm(view, lat, lon);
  return Math.min(...shoreStretches(view).map(([[e0, n0], [e1, n1]]) => {
    const de = e1 - e0, dn = n1 - n0;
    // How far along this stretch its closest point is: 0 at one end, 1 at the other.
    const along = Math.max(0, Math.min(1, ((e - e0) * de + (n - n0) * dn) / (de * de + dn * dn || 1)));
    return Math.hypot(e - (e0 + along * de), n - (n0 + along * dn));
  }));
}

/**
 * The box of sea to ask the data service about: `reachNm` in every direction,
 * as [south, west, north, east]. The edges are rounded to a hundredth of a
 * degree so the request does not carry the watcher's exact position.
 */
export function searchBox(view: ViewConfig, reachNm: number): [number, number, number, number] {
  const dLat = reachNm / 60, dLon = reachNm / (60 * Math.cos(view.latitude * RAD));
  const rounded = (degrees: number) => Math.round(degrees * 100) / 100;
  return [rounded(view.latitude - dLat), rounded(view.longitude - dLon), rounded(view.latitude + dLat), rounded(view.longitude + dLon)];
}

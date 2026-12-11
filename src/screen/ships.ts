/**
 * The silhouettes: one small side-on drawing for each kind of vessel.
 *
 * Colour does the telling apart: a red hull is a tanker, coloured boxes a
 * container ship, grey a warship, white sails a sailboat, green a fishing boat.
 *
 * HOW A SILHOUETTE IS WRITTEN
 * Each one is described in the vessel's own proportions, as if on graph paper
 * one ship-length wide, and then drawn at whatever size and facing is asked for:
 *
 *   - Along the ship, 0 is the stern and 1 is the bow.
 *   - Upward, 0 is the waterline, and heights are a share of the length
 *     (0.1 is a tenth of the ship's length above the water).
 *
 * Four helpers do the drawing, all in those proportions:
 *
 *   shape([[along, up], ...], fill)      a filled outline through the corners given
 *   block(from, to, bottom, top, fill)   a box, such as a cabin or a funnel
 *   stroke(along1, up1, along2, up2)     a thin line, such as a mast or a boom
 *   windows(from, to, up)                a dotted row of windows
 *
 * Shapes and blocks get a black edge unless told otherwise. To add a kind of
 * vessel, copy the nearest `case` below and change the numbers.
 */
import { Canvas, INK, hash, mix, type Ink, type Paint } from "./canvas.ts";
import type { VesselClass } from "../classify.ts";

/** Everything needed to draw one vessel. */
export interface ShipDrawing {
  /** Which silhouette. */
  cls: VesselClass;
  /** Where: the x of the middle of the hull, and the row of the waterline. */
  cx: number;
  waterY: number;
  /** How long to draw the hull, in pixels. */
  lengthPx: number;
  /** Which way the bow points: 1 for right, -1 for left. */
  facing: 1 | -1;
  /** A number unique to the vessel. It fixes the small variations (funnel colour, cargo), so a ship looks the same every time. */
  seed: number;
  /** Under way: sails are up, and there is a wake. */
  moving: boolean;
  /** Speed in knots, which sets the length of the wake. */
  speed: number;
  /** How many rows of the drawing are lost behind the horizon. 0 for a vessel this side of it. */
  sunkPx: number;
}

/** A box on the screen: left, top, right and bottom edges. */
export interface Box { x0: number; y0: number; x1: number; y1: number }

const GREY = mix(INK.WHITE, INK.BLACK, 0.5);
/** The colours a funnel, or a shipping container, may be. */
const FUNNELS: Ink[] = [INK.RED, INK.BLUE, INK.YELLOW, INK.BLACK, INK.GREEN];
const CONTAINERS: Paint[] = [INK.RED, INK.BLUE, INK.GREEN, INK.YELLOW, GREY, INK.RED, INK.BLUE];

/** How tall each silhouette is as a share of its length. Used to place tags above it and to sink it behind the horizon. */
export const TALLNESS: Record<VesselClass, number> = {
  cargo: 0.34, tanker: 0.33, cruise: 0.32, passenger: 0.4, sail: 1.08, yacht: 0.31, fishing: 0.62,
  tug: 0.62, warship: 0.36, patrol: 0.43, pilot: 0.4, research: 0.5, work: 0.38, small: 0.36,
};
/** Long, low ships are drawn this much taller than life, or at this size they would be only a line. */
const STRETCH: Partial<Record<VesselClass, number>> = { cargo: 1.3, tanker: 1.3, cruise: 1.3, warship: 1.25 };

/** Draws one vessel and returns the box it covers. */
export function drawShip(c: Canvas, d: ShipDrawing): Box {
  const L = d.lengthPx;                      // the ship's length in pixels
  const K = STRETCH[d.cls] ?? 1;             // how much taller than life to draw it
  const keel = d.waterY + d.sunkPx;          // where its waterline would be if the horizon were not in the way
  /** From ship proportions to screen pixels: X for a position along the ship, Y for a height above the water. */
  const X = (along: number) => d.cx + d.facing * (along - 0.5) * L;
  const Y = (up: number) => keel - up * L * K;

  // A ship past the horizon is cut off at the horizon row. Remember the old cut-off to put it back afterwards.
  const cutOffBefore = c.clipBottom;
  if (d.sunkPx > 0) c.clipBottom = Math.min(cutOffBefore, d.waterY);

  const shape = (corners: [number, number][], fill: Paint | null, edge: Paint | null = INK.BLACK) => {
    const onScreen = corners.map(([along, up]): [number, number] => [Math.round(X(along)), Math.round(Y(up))]);
    if (fill !== null) c.polygon(onScreen, fill);
    if (edge !== null) c.outline(onScreen, edge);
  };
  const block = (from: number, to: number, bottom: number, top: number, fill: Paint | null, edge: Paint | null = INK.BLACK) => {
    const left = Math.round(Math.min(X(from), X(to))), right = Math.round(Math.max(X(from), X(to)));
    if (fill !== null) c.rect(left, Math.round(Y(top)), right + 1, Math.round(Y(bottom)) + 1, fill);
    if (edge !== null) c.frame(left, Math.round(Y(top)), right + 1, Math.round(Y(bottom)) + 1, edge);
  };
  const stroke = (along1: number, up1: number, along2: number, up2: number, ink: Paint = INK.BLACK) =>
    c.line(X(along1), Y(up1), X(along2), Y(up2), ink);
  const windows = (from: number, to: number, up: number) => {
    const left = Math.round(Math.min(X(from), X(to))), right = Math.round(Math.max(X(from), X(to)));
    for (let x = left; x <= right; x++) if (x % 2) c.set(x, Math.round(Y(up)), INK.BLACK);   // every other pixel
  };
  /** Picks one of a list, the same one every time for this vessel. `which` tells different choices apart. */
  const pick = <T>(list: T[], which: number): T => list[Math.floor(hash(d.seed, which) * list.length) % list.length];

  // The water round the hull: a white line of foam and, when under way, a wake astern and a bow wave.
  if (d.sunkPx === 0) {
    const left = Math.round(Math.min(X(0), X(1))), right = Math.round(Math.max(X(0), X(1)));
    c.rect(left - 2, d.waterY + 1, right + 3, d.waterY + 2, INK.WHITE);
    if (d.moving) {
      const wake = Math.max(8, Math.min(46, d.speed * 2.4));      // longer for a faster vessel
      const stern = Math.round(X(0)), bow = Math.round(X(1)), astern = -d.facing;
      for (let i = 2; i < wake; i++) {                             // two broken lines trailing behind
        if (i % 7 < 5) c.set(stern + astern * i, d.waterY + 1, INK.WHITE);
        if (i > 4 && i % 9 < 4 && i < wake * 0.7) c.set(stern + astern * i, d.waterY + 3, INK.WHITE);
      }
      c.rect(Math.min(bow, bow + d.facing * 3), d.waterY - 1, Math.max(bow, bow + d.facing * 3) + 1, d.waterY + 1, INK.WHITE);
    }
  }

  let top = 0;   // the highest point of the drawing, as a share of length; each case sets it
  switch (d.cls) {
    // A container ship: black hull with a red waterline, stacks of coloured boxes, the bridge and funnel aft, a mast at the bow.
    case "cargo": {
      const f = 0.075;   // freeboard: how high the deck is above the water
      shape([[0, 0], [0, f], [0.93, f], [1, f + 0.03], [0.965, 0]], INK.BLACK);
      block(0.02, 0.955, 0, 0.016, INK.RED, null);
      // The cargo: columns of containers about 7 pixels wide, each column one to three high, each box its own colour.
      const columns = Math.max(3, Math.floor((0.68 * L) / 7));
      const boxHeight = Math.max(2, Math.round(0.032 * L * K));
      const deck = Math.round(Y(f));
      for (let column = 0; column < columns; column++) {
        const edgeA = Math.round(X(0.215 + (0.68 * column) / columns)), edgeB = Math.round(X(0.215 + (0.68 * (column + 1)) / columns));
        const left = Math.min(edgeA, edgeB) + 1, right = Math.max(edgeA, edgeB);      // a one-pixel gap between columns
        const stacked = 1 + Math.floor(hash(d.seed, column, 7) * 3);
        for (let level = 0; level < stacked; level++)
          c.rect(left, deck - (level + 1) * boxHeight, right, deck - level * boxHeight, pick(CONTAINERS, column * 5 + level));
      }
      block(0.05, 0.17, f, f + 0.125, INK.WHITE);
      windows(0.06, 0.16, f + 0.1);
      block(0.08, 0.125, f + 0.125, f + 0.18, pick(FUNNELS, 1));
      stroke(0.95, f + 0.03, 0.95, f + 0.1);
      top = f + 0.18;
      break;
    }
    // A tanker: long red hull, a flat deck of pipes and three short posts, the bridge and funnel aft.
    case "tanker": {
      const f = 0.07;    // freeboard: how high the deck is above the water
      shape([[0, 0], [0, f], [0.93, f], [1, f + 0.028], [0.965, 0]], INK.RED);
      block(0.0, 0.93, f - 0.012, f, INK.BLACK, null);
      block(0.9, 0.985, f, f + 0.022, INK.RED);
      // The flat deck: a run of pipes and three short posts.
      stroke(0.24, f + 0.014, 0.88, f + 0.014);
      for (const u of [0.34, 0.54, 0.74]) stroke(u, f, u, f + 0.05);
      stroke(0.5, f + 0.05, 0.58, f + 0.05);
      block(0.05, 0.17, f, f + 0.12, INK.WHITE);
      windows(0.06, 0.16, f + 0.095);
      block(0.08, 0.125, f + 0.12, f + 0.18, pick([INK.BLACK, INK.BLUE, INK.YELLOW], 1));
      stroke(0.95, f + 0.028, 0.95, f + 0.09);
      top = f + 0.18;
      break;
    }
    // A cruise ship: white hull with a blue band, three decks of windows stepping up, one coloured funnel.
    case "cruise": {
      shape([[0, 0], [0.01, 0.055], [0.95, 0.055], [1, 0.075], [0.955, 0]], INK.WHITE);
      block(0.02, 0.95, 0.012, 0.03, INK.BLUE, null);
      shape([[0.03, 0.055], [0.03, 0.1], [0.86, 0.1], [0.93, 0.055]], INK.WHITE);
      block(0.06, 0.8, 0.1, 0.14, INK.WHITE);
      block(0.12, 0.7, 0.14, 0.175, INK.WHITE);
      windows(0.05, 0.86, 0.078);
      windows(0.08, 0.78, 0.12);
      windows(0.14, 0.68, 0.158);
      shape([[0.3, 0.175], [0.31, 0.24], [0.39, 0.24], [0.42, 0.175]], pick([INK.YELLOW, INK.RED, INK.BLUE], 1));
      stroke(0.62, 0.175, 0.62, 0.22);
      top = 0.24;
      break;
    }
    // A passenger or excursion boat: white hull with a blue line, two decks of windows, a short mast.
    case "passenger": {
      shape([[0, 0], [0.02, 0.1], [0.9, 0.1], [1, 0.135], [0.94, 0]], INK.WHITE);
      stroke(0.03, 0.045, 0.95, 0.045, INK.BLUE);
      block(0.1, 0.72, 0.1, 0.2, INK.WHITE);
      windows(0.13, 0.7, 0.15);
      block(0.2, 0.56, 0.2, 0.275, INK.WHITE);
      windows(0.23, 0.54, 0.24);
      stroke(0.42, 0.275, 0.42, 0.37);
      top = 0.37;
      break;
    }
    // A sailboat: white hull, tall mast, mainsail and jib when under way, bare mast and boom when stopped.
    case "sail": {
      shape([[0.04, 0], [0, 0.09], [0.88, 0.09], [1, 0.115], [0.88, 0]], INK.WHITE);
      stroke(0.06, 0.04, 0.9, 0.04, INK.BLUE);
      stroke(0.47, 0.09, 0.47, 1.04);
      if (d.moving) {
        shape([[0.43, 0.16], [0.43, 1.0], [0.03, 0.16]], INK.WHITE);
        shape([[0.51, 0.13], [0.51, 0.92], [0.98, 0.125]], INK.WHITE);
      } else {
        stroke(0.47, 0.17, 0.08, 0.17);                    // sails down: mast and boom
        stroke(0.47, 1.04, 0.98, 0.12);                    // the wire from masthead to bow
      }
      top = 1.04;
      break;
    }
    // A motor yacht: raked white hull with a blue line, a streamlined cabin and a small upper deck.
    case "yacht": {
      shape([[0, 0], [0, 0.085], [0.84, 0.085], [1, 0.13], [0.9, 0]], INK.WHITE);
      stroke(0.02, 0.04, 0.92, 0.04, INK.BLUE);
      shape([[0.14, 0.085], [0.19, 0.17], [0.6, 0.17], [0.73, 0.085]], INK.WHITE);
      windows(0.22, 0.64, 0.13);
      shape([[0.26, 0.17], [0.28, 0.22], [0.48, 0.22], [0.54, 0.17]], INK.WHITE);
      stroke(0.38, 0.22, 0.38, 0.29);
      top = 0.29;
      break;
    }
    // A fishing boat: green hull, wheelhouse forward, a mast with its boom, and a frame at the stern for the nets.
    case "fishing": {
      shape([[0.02, 0], [0, 0.12], [0.84, 0.1], [1, 0.155], [0.92, 0]], INK.GREEN);
      block(0.57, 0.8, 0.1, 0.24, INK.WHITE);
      block(0.62, 0.76, 0.17, 0.21, INK.BLACK, null);
      stroke(0.44, 0.1, 0.44, 0.58);
      stroke(0.44, 0.52, 0.1, 0.22);                       // the boom aft
      stroke(0.44, 0.56, 0.9, 0.32);                       // the wire from masthead to bow
      block(0.05, 0.08, 0.11, 0.24, INK.BLACK, null);      // the frame for the nets
      top = 0.58;
      break;
    }
    // A tug: short, deep black hull, a tall two-storey wheelhouse, a yellow funnel with a black top.
    case "tug": {
      shape([[0, 0], [0, 0.14], [0.2, 0.12], [0.85, 0.12], [1, 0.2], [0.93, 0]], INK.BLACK);
      block(0.03, 0.93, 0, 0.022, INK.RED, null);
      block(0.4, 0.74, 0.12, 0.3, INK.WHITE);
      windows(0.43, 0.72, 0.24);
      block(0.5, 0.7, 0.3, 0.41, INK.WHITE);
      block(0.54, 0.67, 0.34, 0.38, INK.BLACK, null);
      block(0.26, 0.36, 0.12, 0.36, INK.YELLOW);
      block(0.26, 0.36, 0.32, 0.36, INK.BLACK, null);
      stroke(0.6, 0.41, 0.6, 0.58);
      top = 0.58;
      break;
    }
    // A warship: low grey hull with a rising bow, grey deckhouses, a tall mast with a crossbar, a gun forward.
    case "warship": {
      shape([[0, 0], [0.02, 0.055], [0.6, 0.055], [1, 0.1], [0.93, 0]], GREY);
      shape([[0.2, 0.055], [0.22, 0.1], [0.63, 0.1], [0.67, 0.055]], GREY);
      block(0.3, 0.4, 0.1, 0.145, GREY);
      block(0.5, 0.61, 0.1, 0.155, GREY);
      stroke(0.54, 0.155, 0.54, 0.28);
      stroke(0.5, 0.235, 0.58, 0.235);
      stroke(0.35, 0.145, 0.35, 0.19);
      block(0.77, 0.81, 0.08, 0.105, INK.BLACK, null);     // the gun
      stroke(0.81, 0.1, 0.88, 0.115);
      top = 0.28;
      break;
    }
    // A Coast Guard or patrol boat: white hull with the slanted red and blue stripe, a cabin, a mast.
    case "patrol": {
      shape([[0, 0], [0, 0.1], [0.87, 0.1], [1, 0.145], [0.92, 0]], INK.WHITE);
      shape([[0.68, 0.005], [0.74, 0.005], [0.81, 0.1], [0.75, 0.1]], INK.RED, null);   // the slanted stripe
      stroke(0.65, 0.005, 0.72, 0.1, INK.BLUE);
      block(0.28, 0.6, 0.1, 0.21, INK.WHITE);
      windows(0.31, 0.58, 0.165);
      block(0.36, 0.52, 0.21, 0.265, INK.WHITE);
      stroke(0.44, 0.265, 0.44, 0.4);
      stroke(0.4, 0.35, 0.48, 0.35);
      top = 0.4;
      break;
    }
    // A pilot boat: black hull, a yellow cabin, a short mast.
    case "pilot": {
      shape([[0, 0], [0, 0.11], [0.86, 0.11], [1, 0.15], [0.93, 0]], INK.BLACK);
      block(0.25, 0.68, 0.11, 0.25, INK.YELLOW);
      windows(0.28, 0.66, 0.2);
      stroke(0.45, 0.25, 0.45, 0.37);
      top = 0.37;
      break;
    }
    // A research vessel: black hull with a blue band, the house forward, a mast with a round dome, a lifting frame over the stern.
    case "research": {
      shape([[0, 0], [0, 0.09], [0.9, 0.09], [1, 0.125], [0.94, 0]], INK.BLACK);
      block(0.02, 0.93, 0.055, 0.075, INK.BLUE, null);
      block(0.42, 0.76, 0.09, 0.2, INK.WHITE);
      windows(0.45, 0.74, 0.155);
      block(0.5, 0.7, 0.2, 0.265, INK.WHITE);
      stroke(0.6, 0.265, 0.6, 0.44);
      c.disc(X(0.6), Y(0.46), Math.max(1.5, 0.022 * L), INK.BLACK);
      stroke(0.02, 0.09, 0.07, 0.27);                      // the lifting frame over the stern
      stroke(0.07, 0.27, 0.15, 0.27);
      stroke(0.15, 0.27, 0.17, 0.09);
      block(0.25, 0.34, 0.09, 0.14, INK.YELLOW);
      top = 0.47;
      break;
    }
    // A workboat: black hull, a small white wheelhouse aft, deck gear and a crane arm.
    case "work": {
      shape([[0, 0], [0, 0.1], [0.88, 0.1], [1, 0.14], [0.94, 0]], INK.BLACK);
      block(0.1, 0.32, 0.1, 0.25, INK.WHITE);
      windows(0.13, 0.3, 0.2);
      block(0.44, 0.56, 0.1, 0.16, INK.YELLOW);
      stroke(0.5, 0.16, 0.72, 0.34);                       // the crane arm
      stroke(0.5, 0.16, 0.5, 0.26);
      stroke(0.21, 0.25, 0.21, 0.35);
      top = 0.35;
      break;
    }
    // A small open boat: a grey hull and a steering console.
    case "small": {
      shape([[0, 0], [0.03, 0.15], [0.78, 0.15], [1, 0.21], [0.88, 0]], GREY);
      block(0.34, 0.5, 0.15, 0.32, INK.BLACK, null);
      top = 0.32;
      break;
    }
  }

  c.clipBottom = cutOffBefore;
  // The box the drawing covers, so tags and other lettering can keep clear of it.
  return {
    x0: Math.round(Math.min(X(0), X(1))), x1: Math.round(Math.max(X(0), X(1))),
    y0: Math.round(Y(top)), y1: d.sunkPx > 0 ? d.waterY : d.waterY + 2,
  };
}

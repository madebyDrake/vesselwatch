/**
 * A drawing surface that can only hold the panel's six inks.
 *
 * Every pixel is a number from 0 to 5 naming one ink, so a colour the panel
 * cannot show simply cannot be drawn. Edges are hard, never blurred, because
 * e-paper has no in-between shades. In-between tones (grey, pale blue, sand)
 * are made the way a newspaper photo makes them: a fixed pattern of dots of
 * two inks.
 *
 * Nothing here comes from a graphics library. A Cloudflare Worker has none,
 * and the few shapes the screen needs are short enough to write out.
 */
import { ATLAS, type FontName, type Glyph, type Mask } from "./fonts.generated.ts";

export const INK = { BLACK: 0, WHITE: 1, RED: 2, YELLOW: 3, BLUE: 4, GREEN: 5 } as const;
export type Ink = (typeof INK)[keyof typeof INK];

/** The colour sent to the panel for each ink, in the order above: pure colours, which its driver maps straight to inks. */
export const DEVICE_PALETTE: [number, number, number][] = [
  [0, 0, 0], [255, 255, 255], [255, 0, 0], [255, 255, 0], [0, 0, 255], [0, 255, 0],
];
/** A GUESS at how each ink looks on a real panel, for previews only. Replace with colours taken from a photo of yours. */
export const PAPER_PALETTE: [number, number, number][] = [
  [38, 36, 44], [226, 223, 210], [163, 48, 42], [214, 189, 52], [46, 72, 132], [66, 116, 78],
];

/** What to draw with: one ink, or a rule that picks the ink for each pixel (a pattern). */
export type Paint = Ink | ((x: number, y: number) => Ink);

const inkAt = (paint: Paint, x: number, y: number): Ink => (typeof paint === "number" ? paint : paint(x, y));

/**
 * The dot pattern behind every mixed tone: a 4x4 grid of the numbers 0-15,
 * arranged so that switching on "all cells below N" gives an even sprinkle of
 * N dots in every 16 pixels. (Printers call this an ordered dither.)
 */
const PATTERN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** True for `share` (0 to 1) of all pixels, evenly sprinkled. */
export function dot(x: number, y: number, share: number): boolean {
  return PATTERN[(y & 3) * 4 + (x & 3)] < Math.round(share * 16);
}

/** A tone made of two inks: `share` (0 to 1) of the pixels are `top`, the rest `base`. */
export function mix(base: Ink, top: Ink, share: number): Paint {
  return (x, y) => (dot(x, y, share) ? top : base);
}

/**
 * A number between 0 and 1 that looks random but is always the same for the
 * same inputs. It scatters waves, tufts and flowers, so the picture has
 * variety and yet is identical every time it is drawn.
 */
export function hash(a: number, b = 0, c = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ------------------------------------------------------------- lettering

/** Letter shapes are stored as packed text. Unpack each one once and keep it. */
const unpacked = new Map<string, Uint8Array>();
function bitsOf(mask: Mask): Uint8Array {
  let bits = unpacked.get(mask.bits);
  if (!bits) {
    bits = Uint8Array.from(atob(mask.bits), (ch) => ch.charCodeAt(0));
    unpacked.set(mask.bits, bits);
  }
  return bits;
}

/** The shape of one letter. A character the font lacks is drawn as "?". */
const glyph = (font: FontName, ch: string): Glyph => ATLAS[font][ch] ?? ATLAS[font]["?"];

/** How far to move along after a letter, in whole pixels. (Fractions make hard-edged letters space unevenly.) */
const advance = (font: FontName, ch: string) => Math.round(glyph(font, ch).adv);

interface TextOptions {
  /** Extra pixels between letters. */
  tracking?: number;
  /** An ink to outline every letter with, so a pattern behind small text cannot break it up. */
  halo?: Ink;
}

export class Canvas {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Nothing is drawn on or below this row. Used to sink a ship behind the horizon. */
  clipBottom = Infinity;

  /** A blank canvas of one ink, or a copy of an existing picture's pixels. */
  constructor(width: number, height: number, fill: Ink = INK.WHITE, copyOf?: Uint8Array) {
    this.width = width;
    this.height = height;
    this.pixels = copyOf ? copyOf.slice() : new Uint8Array(width * height).fill(fill);
  }

  get(x: number, y: number): Ink {
    return this.pixels[y * this.width + x] as Ink;
  }

  /** Colours one pixel. Anything off the canvas, or below the clip row, is quietly ignored. */
  set(x: number, y: number, paint: Paint) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height && y < this.clipBottom)
      this.pixels[y * this.width + x] = inkAt(paint, x, y);
  }

  /** A filled box from (x0, y0) up to, but not including, (x1, y1). */
  rect(x0: number, y0: number, x1: number, y1: number, paint: Paint) {
    for (let y = Math.round(y0); y < Math.round(y1); y++)
      for (let x = Math.round(x0); x < Math.round(x1); x++) this.set(x, y, paint);
  }

  /** The outline of that box, one pixel thick. */
  frame(x0: number, y0: number, x1: number, y1: number, paint: Paint) {
    this.rect(x0, y0, x1, y0 + 1, paint);
    this.rect(x0, y1 - 1, x1, y1, paint);
    this.rect(x0, y0, x0 + 1, y1, paint);
    this.rect(x1 - 1, y0, x1, y1, paint);
  }

  /**
   * A straight line one pixel thick. It steps one pixel at a time, keeping a
   * running tally of how far it has drifted from the true line to decide
   * whether the next step goes across, down, or both.
   */
  line(x0: number, y0: number, x1: number, y1: number, paint: Paint) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const across = Math.abs(x1 - x0), down = -Math.abs(y1 - y0);
    const stepX = x0 < x1 ? 1 : -1, stepY = y0 < y1 ? 1 : -1;
    let drift = across + down;
    for (;;) {
      this.set(x0, y0, paint);
      if (x0 === x1 && y0 === y1) break;
      const twice = 2 * drift;
      if (twice >= down) { drift += down; x0 += stepX; }
      if (twice <= across) { drift += across; y0 += stepY; }
    }
  }

  /**
   * A filled shape with the given corners. Row by row, it finds where the
   * shape's edges cross the middle of the row, then fills between each pair
   * of crossings.
   */
  polygon(corners: [number, number][], paint: Paint) {
    const ys = corners.map(([, y]) => y);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const mid = y + 0.5;
      const crossings: number[] = [];
      corners.forEach(([xa, ya], i) => {
        const [xb, yb] = corners[(i + 1) % corners.length];
        if (ya <= mid !== yb <= mid) crossings.push(xa + ((mid - ya) / (yb - ya)) * (xb - xa));
      });
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) this.rect(crossings[i], y, crossings[i + 1], y + 1, paint);
    }
  }

  /** The edge of that shape, one pixel thick. */
  outline(corners: [number, number][], paint: Paint) {
    corners.forEach(([xa, ya], i) => {
      const [xb, yb] = corners[(i + 1) % corners.length];
      this.line(xa, ya, xb, yb, paint);
    });
  }

  /** A filled circle. */
  disc(cx: number, cy: number, radius: number, paint: Paint) {
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++)
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius * radius) this.set(x, y, paint);
  }

  // ------------------------------------------------------------- text

  /** The width of a piece of text in pixels. */
  static measure(text: string, font: FontName, tracking = 0): number {
    const letters = [...text];
    return letters.reduce((width, ch) => width + advance(font, ch), 0) + tracking * Math.max(0, letters.length - 1);
  }

  /** Presses one letter shape onto the canvas. */
  private stamp(mask: Mask, x: number, y: number, ink: Ink) {
    const bits = bitsOf(mask);
    for (let row = 0; row < mask.h; row++)
      for (let col = 0; col < mask.w; col++) {
        const i = row * mask.w + col;
        if (bits[i >> 3] & (0x80 >> (i & 7))) this.set(Math.floor(x) + mask.x + col, Math.floor(y) + mask.y + row, ink);
      }
  }

  /** Text starting at x, with y the top of the line. The outlines go down first, then the letters on top. */
  text(text: string, x: number, y: number, font: FontName, ink: Ink, options: TextOptions = {}) {
    const letters = [...text];
    const each = (draw: (shape: Glyph, at: number) => void) => {
      let at = x;
      for (const ch of letters) {
        draw(glyph(font, ch), at);
        at += advance(font, ch) + (options.tracking ?? 0);
      }
    };
    const halo = options.halo;
    if (halo !== undefined) each((shape, at) => shape.halo && this.stamp(shape.halo, at, y, halo));
    each((shape, at) => this.stamp(shape.plain, at, y, ink));
  }

  /** Text centred on cx. */
  centred(text: string, cx: number, y: number, font: FontName, ink: Ink, options: TextOptions = {}) {
    this.text(text, cx - Canvas.measure(text, font, options.tracking ?? 0) / 2, y, font, ink, options);
  }
}

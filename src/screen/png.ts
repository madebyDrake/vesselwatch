/**
 * Writing the picture out as a PNG file, by hand.
 *
 * Because the panel has only six inks, the file can be the simplest kind of
 * PNG there is: a list of six colours, then one small number per pixel saying
 * which of the six it is. That keeps the file to about 10 KB.
 *
 * A PNG is a fixed opening signature followed by labelled "chunks": one for
 * the size (IHDR), one for the list of colours (PLTE), one for the squeezed
 * pixel data (IDAT) and an empty one to mark the end (IEND). Each chunk
 * carries a checksum so a reader can tell if it was damaged on the way.
 */

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** A look-up table for the checksum (the standard "CRC-32"), worked out once. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The checksum of some bytes. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One labelled chunk: its length, its four-letter label, its contents, then the checksum of label and contents. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Squeezes the pixel data with the compressor built into the platform (the same one in browsers, Node and Workers). */
async function deflate(raw: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Builds the PNG. `pixels` holds one ink number per pixel, row by row; `palette` gives the colour for each ink. */
export async function encodePNG(width: number, height: number, pixels: Uint8Array,
                                palette: [number, number, number][]): Promise<Uint8Array> {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;      // each pixel's number takes 8 bits
  header[9] = 3;      // "type 3" means the numbers refer to a list of colours
  // (the other three settings stay at 0, the standard choices)

  const plte = new Uint8Array(palette.length * 3);
  palette.forEach(([r, g, b], i) => plte.set([r, g, b], i * 3));

  const raw = new Uint8Array(height * (width + 1));          // PNG wants one extra 0 at the start of every row
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);

  const parts = [SIGNATURE, chunk("IHDR", header), chunk("PLTE", plte),
                 chunk("IDAT", await deflate(raw)), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

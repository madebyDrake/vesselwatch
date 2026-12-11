/**
 * Live vessel positions, from Open Waters AIS (https://openwaters.io/ais/).
 *
 * One ordinary web request asks for every vessel heard from lately inside a
 * box of sea. The answer comes back in GeoJSON, a common format for map data.
 * This file turns it into the plain `Vessel` list the rest of the code uses,
 * so switching to a different service later means changing only this file.
 *
 * Open Waters gathers AIS from volunteer shore receivers (AISHub and others).
 * It is free for personal, non-commercial use; a personal token is optional for
 * a box this small. It only knows about vessels that broadcast AIS: ships, most
 * yachts and working boats, few small skiffs, and warships only when they choose.
 */
import { cleanName, type Vessel } from "./classify.ts";

export const SOURCE_NAME = "Open Waters AIS";
const ADDRESS = "https://ais.openwaters.io/v1/vessels";

/** A value from the service as a number, or null if it is missing or not a real number. */
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The same, treating anything at or above `limit` as missing. AIS sends out-of-range numbers to mean "not available". */
const below = (value: unknown, limit: number): number | null => {
  const n = number(value);
  return n !== null && n < limit ? n : null;
};

/**
 * Turns the service's answer into a list of vessels. The answer is a list of
 * "features", each a position plus a bag of properties. Buoys, shore stations
 * and anything without a position or a time are left out.
 */
export function fromOpenWaters(answer: unknown): Vessel[] {
  const features = (answer as { features?: unknown })?.features;
  if (!Array.isArray(features)) throw new Error("the data service's answer had no list of vessels");

  const vessels: Vessel[] = [];
  for (const feature of features) {
    const p: Record<string, unknown> = feature?.properties ?? {};
    const [longitude, latitude] = feature?.geometry?.coordinates ?? [];
    const mmsi = number(p.mmsi), seen = Date.parse(String(p.seen));
    if (p.kind !== "vessel" || mmsi === null || number(latitude) === null || number(longitude) === null || Number.isNaN(seen)) continue;
    vessels.push({
      mmsi, latitude, longitude, seen,
      name: cleanName(typeof p.name === "string" ? p.name : null),
      type: number(p.type),
      sog: below(p.sog, 102),            // 102.3 knots means "speed not available"
      cog: below(p.cog, 360),            // 360 means "course not available"
      heading: below(p.heading, 360),    // 511 means "heading not available"
      length: number(p.length),
      navStatus: number(p.nav_status),
    });
  }
  return vessels;
}

/**
 * Asks the service for every vessel inside a box of sea, given as
 * [south, west, north, east]. It asks for vessels heard from in the last
 * 40 minutes, or the last 20 if they were moving.
 */
export async function fetchVessels(box: [number, number, number, number], token?: string): Promise<Vessel[]> {
  const headers: Record<string, string> = {
    "User-Agent": "vesselwatch/1.1 (personal e-paper display)",   // the service asks callers to say who they are
    Accept: "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${ADDRESS}?bbox=${box.join(",")}&max_age=40m&max_age_moving=20m`,
                               { headers, signal: AbortSignal.timeout(12_000) });   // give up after 12 seconds
  if (!response.ok) throw new Error(`the data service answered ${response.status}`);
  return fromOpenWaters(await response.json());
}

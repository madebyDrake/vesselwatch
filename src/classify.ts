/**
 * What kind of vessel is it?
 *
 * Every AIS broadcast carries a two-digit "ship type" that the crew set once,
 * often carelessly, and a name typed in by hand. This file turns the pair
 * into one of the fourteen silhouettes the screen can draw, plus the plain
 * word shown on the tag ("Tanker", "Sailboat", "Warship").
 *
 * To teach it something new, add a line to one of the two tables below.
 */

/** The fourteen silhouettes. Each has a drawing in screen/ships.ts. */
export type VesselClass =
  | "cargo" | "tanker" | "cruise" | "passenger" | "sail" | "yacht" | "fishing"
  | "tug" | "warship" | "patrol" | "pilot" | "research" | "work" | "small";

export interface Kind {
  /** Which silhouette to draw. */
  cls: VesselClass;
  /** The word on the tag. */
  word: string;
}

/** One vessel, in the form the rest of the code uses, whatever service it came from. */
export interface Vessel {
  /** The vessel's nine-digit radio identity (its MMSI). Used to tell vessels apart. */
  mmsi: number;
  name: string | null;
  /** The AIS ship type, 0 to 99, if the vessel sent one. */
  type: number | null;
  latitude: number;
  longitude: number;
  /** Speed in knots ("speed over ground"). */
  sog: number | null;
  /** The compass direction it is actually moving in ("course over ground"). */
  cog: number | null;
  /** The compass direction its bow points, which wind and current can make differ from its course. */
  heading: number | null;
  /** Length in metres. */
  length: number | null;
  /** What the crew say it is doing, as an AIS code. 1 means at anchor, 5 means moored. */
  navStatus: number | null;
  /** When it was last heard from, as a JavaScript timestamp (milliseconds). */
  seen: number;
}

/** Things crews leave in the name box that are not names. */
const NOT_A_NAME = new Set(["", "UNAVAILABLE", "UNKNOWN", "NONE", "NULL", "N/A", "NO NAME", "NONAME"]);

/**
 * Tidies a name as broadcast: capitals, single spaces, and no stray
 * punctuation at either end. "LEGACY        ?" becomes "LEGACY".
 */
export function cleanName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const name = raw.toUpperCase().replace(/["@]/g, " ").replace(/\s+/g, " ").replace(/^[\s\-_.?]+|[\s\-_.?]+$/g, "");
  return NOT_A_NAME.has(name) ? null : name;
}

/** A typical length in metres for each kind, used when a vessel has not sent its own. */
export const TYPICAL_LENGTH: Record<VesselClass, number> = {
  cargo: 220, tanker: 200, cruise: 280, passenger: 28, sail: 12, yacht: 16, fishing: 18,
  tug: 28, warship: 150, patrol: 26, pilot: 15, research: 45, work: 30, small: 7,
};

/**
 * Names that give the kind away, checked first because crews often leave the
 * ship type on "other". Each line: what to look for in the name, then the kind.
 * (\b means "at the edge of a word", ^ means "at the very start".)
 */
const BY_NAME: [looksLike: RegExp, cls: VesselClass, word: string][] = [
  [/\bWARSHIP\b|^USS\b|\bNAVY\b|^USNS\b/, "warship", "Warship"],
  [/COAST ?GUARD|^USCGC?\b|^CGC\b|^CG ?\d/, "patrol", "Coast Guard"],
  [/^R\/V\b|\bRESEARCH\b|\bSURVEY/, "research", "Research vessel"],
  [/\bPILOT/, "pilot", "Pilot boat"],
  [/^S\/V\b|^SV\b/, "sail", "Sailboat"],
  [/^M\/Y\b/, "yacht", "Motor yacht"],
  [/\bTUG\b/, "tug", "Tug"],
];

/** The AIS ship types that mean one thing. Each line: first and last type number, then the kind. */
const BY_TYPE: [from: number, to: number, cls: VesselClass, word: string][] = [
  [30, 30, "fishing", "Fishing boat"],
  [31, 32, "tug", "Tug, towing"],
  [33, 33, "work", "Dredger"],
  [34, 34, "work", "Dive boat"],
  [36, 36, "sail", "Sailboat"],
  [40, 49, "passenger", "High-speed craft"],
  [50, 50, "pilot", "Pilot boat"],
  [51, 51, "patrol", "Rescue boat"],
  [52, 52, "tug", "Tug"],
  [53, 53, "work", "Port tender"],
  [55, 55, "patrol", "Patrol boat"],
  [58, 58, "patrol", "Medical boat"],
  [70, 79, "cargo", "Cargo ship"],
  [80, 89, "tanker", "Tanker"],
];

export function classify(v: Pick<Vessel, "name" | "type" | "length">): Kind {
  const name = v.name ?? "", type = v.type ?? -1, length = v.length ?? 0;
  const kind = (cls: VesselClass, word: string): Kind => ({ cls, word });

  // 1. Names that settle it, with two that also depend on size or type.
  if (/^US GOV/.test(name)) return type === 35 || length >= 60 ? kind("warship", "Warship") : kind("patrol", "Government boat");
  if (/RHIB/.test(name)) return kind("small", type === 35 ? "Military RHIB" : "RHIB");
  for (const [looksLike, cls, word] of BY_NAME) if (looksLike.test(name)) return kind(cls, word);

  // 2. Ship types whose meaning depends on size.
  if (type === 35) return length > 0 && length < 30 ? kind("small", "Military craft") : kind("warship", "Warship");
  if (type === 37) return kind("yacht", length >= 24 ? "Motor yacht" : "Pleasure craft");
  if (type >= 60 && type <= 69) return length >= 120 ? kind("cruise", "Cruise ship") : kind("passenger", "Passenger boat");

  // 3. Ship types that mean one thing.
  for (const [from, to, cls, word] of BY_TYPE) if (type >= from && type <= to) return kind(cls, word);

  // 4. "Other", blank or nonsense: go by size alone.
  if (length >= 100) return kind("cargo", "Ship");
  if (length >= 20) return kind("work", type === 54 ? "Workboat" : "Vessel");
  if (length > 0) return kind("small", "Small craft");
  return kind("work", "Vessel");
}

/**
 * A fair guess at how high the top of a vessel stands above the water, in
 * feet, from its kind and length. This decides how far past the horizon it
 * can still be seen: a sailboat is mostly mast, a tanker mostly hull.
 */
export function heightFt(cls: VesselClass, lengthM: number): number {
  const metres =
    cls === "sail" ? Math.min(32, 1.25 * lengthM + 1)
    : cls === "cargo" || cls === "tanker" ? Math.min(58, 0.16 * lengthM + 12)
    : cls === "cruise" ? Math.min(65, 0.18 * lengthM + 12)
    : cls === "warship" ? Math.min(45, 0.2 * lengthM + 8)
    : cls === "small" ? Math.max(1.5, 0.3 * lengthM)
    : Math.min(26, 0.32 * lengthM + 2);
  return metres * 3.281;
}

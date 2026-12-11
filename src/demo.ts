/**
 * Pretend traffic, for judging the picture and for tests. Never mixed with live data.
 *
 * Each entry is placed by bearing and range from the watcher, not by latitude
 * and longitude, so the same demo works wherever the view is set.
 */
import type { Vessel } from "./classify.ts";
import type { ViewConfig } from "./view.ts";

const RAD = Math.PI / 180;

interface Pretend {
  name: string | null; type: number; bearing: number; rangeNm: number;
  sog: number; cog: number | null; length: number | null; navStatus?: number; mmsi: number;
}

export const DEMOS: Record<string, Pretend[]> = {
  /** A busy afternoon: one of nearly everything. */
  busy: [
    { mmsi: 477123400, name: "EVER LAUREL", type: 71, bearing: 208, rangeNm: 16.8, sog: 17.2, cog: 322, length: 335 },
    { mmsi: 538006121, name: "PACIFIC JEWEL", type: 80, bearing: 281, rangeNm: 12.4, sog: 11.8, cog: 148, length: 228 },
    { mmsi: 369970120, name: "WARSHIP 112", type: 35, bearing: 243, rangeNm: 9.6, sog: 14, cog: 336, length: 155 },
    { mmsi: 367708611, name: "WINDSONG", type: 36, bearing: 226, rangeNm: 2.3, sog: 5.4, cog: 318, length: 12 },
    { mmsi: 367445020, name: "OCEANSIDE 95", type: 60, bearing: 301, rangeNm: 3.6, sog: 9.5, cog: 165, length: 29 },
    { mmsi: 367123987, name: "SEA STAR", type: 30, bearing: 262, rangeNm: 1.3, sog: 2.1, cog: 190, length: 17 },
    { mmsi: 338221457, name: "BLUE HORIZON", type: 37, bearing: 190, rangeNm: 5.2, sog: 18, cog: 338, length: 21 },
    { mmsi: 367001230, name: "R/V SALLY RIDE", type: 90, bearing: 315, rangeNm: 7.4, sog: 0.2, cog: null, length: 73, navStatus: 0 },
  ],
  /** A quiet morning: a sailboat close in, a ship hull-down. */
  quiet: [
    { mmsi: 367708613, name: null, type: 36, bearing: 258, rangeNm: 1.1, sog: 4.2, cog: 160, length: 10 },
    { mmsi: 636091234, name: "MAERSK ALTAIR", type: 70, bearing: 228, rangeNm: 19, sog: 15.5, cog: 140, length: 300 },
  ],
  /** Nothing in sight: one ship ten minutes from rising over the horizon, one far off that gets no mention. */
  empty: [
    { mmsi: 636092002, name: "PACIFIC TRADER", type: 70, bearing: 262, rangeNm: 24.8, sog: 18, cog: 82, length: 300 },
    { mmsi: 636092001, name: "ALIAGA EXPRESS", type: 70, bearing: 278, rangeNm: 29, sog: 12, cog: 141, length: 186 },
  ],
  /** Working craft and a cruise ship. */
  working: [
    { mmsi: 311000912, name: "DISCOVERY PRINCESS", type: 60, bearing: 236, rangeNm: 6.8, sog: 16, cog: 325, length: 330 },
    { mmsi: 366999712, name: "USCGC BENJAMIN BOTTOMS", type: 55, bearing: 205, rangeNm: 3.1, sog: 12, cog: 300, length: 47 },
    { mmsi: 367551110, name: "DELTA BILLIE", type: 52, bearing: 292, rangeNm: 4.4, sog: 7, cog: 150, length: 30 },
    { mmsi: 367331871, name: "SD PILOTBOAT", type: 50, bearing: 270, rangeNm: 2.0, sog: 20, cog: 170, length: 15 },
    { mmsi: 367222333, name: "MANSON 8", type: 33, bearing: 318, rangeNm: 1.6, sog: 0, cog: null, length: 60, navStatus: 1 },
    { mmsi: 338400411, name: "0437(RHIB)", type: 35, bearing: 248, rangeNm: 0.8, sog: 28, cog: 340, length: 11 },
    { mmsi: 367708620, name: "LIQUID LIFE", type: 37, bearing: 182, rangeNm: 0.5, sog: 0, cog: null, length: 9 },
  ],
};

/**
 * The pretend vessels were laid out for a frame centred on 250 degrees and 160
 * wide. They are swung and spread to fit whatever view config.ts describes, so
 * the demo fills the frame on any coast.
 */
export function demoVessels(view: ViewConfig, which: string, now: number): Vessel[] {
  const swing = view.centreBearing - 250, spread = view.fieldOfView / 160;
  return (DEMOS[which] ?? DEMOS.busy).map((p) => {
    const bearing = view.centreBearing + (p.bearing - 250) * spread;
    return {
      mmsi: p.mmsi, name: p.name, type: p.type, sog: p.sog, heading: null, length: p.length,
      cog: p.cog === null ? null : (((p.cog + swing) % 360) + 360) % 360,
      navStatus: p.navStatus ?? null, seen: now,
      latitude: view.latitude + (p.rangeNm * Math.cos(bearing * RAD)) / 60,
      longitude: view.longitude + (p.rangeNm * Math.sin(bearing * RAD)) / (60 * Math.cos(view.latitude * RAD)),
    };
  });
}

/**
 * Some tests check the example view that ships with the project (Tamarack
 * Beach, Carlsbad): real places, real harbours. Once src/config.ts describes another
 * coast those would fail for no good reason, so they are skipped, and say so.
 * The tests of the geometry and of the drawing itself always run.
 */
import { CONFIG } from "../src/config.ts";
import type { ViewConfig } from "../src/view.ts";

/** The example view, written out so the geometry tests do not depend on config.ts. */
export const EXAMPLE: ViewConfig = { latitude: 33.1505, longitude: -117.3483, eyeHeightFt: 50, centreBearing: 248, fieldOfView: 160 };

const same = CONFIG.latitude === EXAMPLE.latitude && CONFIG.longitude === EXAMPLE.longitude
  && CONFIG.eyeHeightFt === EXAMPLE.eyeHeightFt && CONFIG.centreBearing === EXAMPLE.centreBearing
  && CONFIG.fieldOfView === EXAMPLE.fieldOfView && CONFIG.maxRangeNm === 30 && CONFIG.arrivingMinutes === 10
  && CONFIG.movingStaleMinutes === 15 && CONFIG.stoppedStaleMinutes === 40;

/** Pass as a test's options: runs it only while config.ts still describes the example view. */
export const EXAMPLE_ONLY = { skip: same ? false : "written for the example view at Tamarack Beach; config.ts now describes another" };

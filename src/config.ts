/**
 * ============================================================================
 *  VESSELWATCH SETTINGS: the one file to edit to make this screen your own.
 * ============================================================================
 *
 * Everything that describes YOUR view lives here: where you stand, which way
 * you face, what counts as "in sight", the land on your horizon and the line
 * of your shore. Nothing else in src/ needs to change to move the screen to
 * another coast.
 *
 * After editing:   npm run preview    draws sample pictures into out/
 *                  npm test           checks the geometry still holds
 *                  npm run deploy     puts it live
 *
 * The values below are an example: Tamarack Beach in Carlsbad, California,
 * looking out over the Pacific. README.md, "Make it yours", walks
 * through changing each section.
 */

/** One stretch of land standing on the horizon. */
export interface HorizonLand {
  /** Written above it on the screen. Leave "" for no name. */
  name: string;
  /** Where the name is centred (degrees true) and how far above the horizon it sits (pixels). */
  nameBearing: number;
  nameLift: number;
  /** "near" is drawn darker than "far". Purely for looks: nearer land reads as more solid. */
  tone: "near" | "far";
  /**
   * The skyline, left to right: [bearing in degrees true, height in pixels].
   * Heights are artistic, about six times taller than life, or distant land
   * would be a one-pixel smudge. Start and end a shape at height 0 unless it
   * runs off the edge of the frame.
   */
  skyline: [bearing: number, heightPx: number][];
}

export const CONFIG = {
  // -------------------------------------------------------------------------
  // 1. WHERE YOU STAND
  // -------------------------------------------------------------------------

  /** The title in the top-left corner of the screen. */
  title: "Vesselwatch: Tamarack",

  /** Your time zone (an IANA name), for the clock in the status line. */
  timeZone: "America/Los_Angeles",

  /**
   * The watcher's position, decimal degrees. A public spot near you is plenty:
   * at ship distances a few hundred metres change nothing. If you would rather
   * not publish your exact position, leave a nearby public place here and set
   * the two secrets HOME_LATITUDE and HOME_LONGITUDE instead (see README).
   */
  latitude: 33.1505,
  longitude: -117.3483,

  /**
   * Height of your eye above the sea, in feet. This sets how far away the
   * horizon is: 1.17 x the square root of the height, in nautical miles.
   * 50 ft gives 8.3 nm; 6 ft on a beach gives 2.9 nm; 300 ft gives 20 nm.
   * (50 is an example height, about that of a low coastal bluff.)
   */
  eyeHeightFt: 50,

  /**
   * The compass bearing (degrees true) at the centre of the screen. For a
   * view straight out to sea, use the direction square to your coastline.
   * `npm run coast` works this out for you from public coastline data.
   */
  centreBearing: 248,

  /**
   * How many degrees the screen takes in, edge to edge (60-180). A person
   * takes in about 120 at once. 160 lets the coast close both ends here.
   */
  fieldOfView: 160,

  // -------------------------------------------------------------------------
  // 2. WHAT COUNTS AS "IN SIGHT"
  // -------------------------------------------------------------------------

  /** Nothing farther than this (nautical miles) is ever drawn, however tall. */
  maxRangeNm: 30,

  /** A vessel under way and not heard from for this many minutes is dropped. */
  movingStaleMinutes: 15,
  /** The same for a vessel that was stopped when last heard. */
  stoppedStaleMinutes: 40,

  /**
   * A vessel out of sight gets a pennant on the horizon only if, holding its
   * course and speed, it will be in sight within this many minutes. Set to 0
   * to never mention anything out of sight.
   */
  arrivingMinutes: 10,

  /**
   * A stopped vessel closer than this to the shore (nautical miles), and more
   * than 3 nm from you, is taken to be on a mooring and left out. This keeps
   * marinas off the screen where the shoreline data below is too coarse to.
   */
  mooredNearShoreNm: 0.7,

  /** The most vessels, name tags and pennants in one picture. */
  maxVessels: 14,
  maxTags: 9,
  maxPennants: 3,

  // -------------------------------------------------------------------------
  // 3. HOW THE SCENE IS DRAWN
  // -------------------------------------------------------------------------

  /** Distances (nautical miles) marked down the left edge of the sea. */
  rangeMarksNm: [4, 2, 1, 0.5],

  /**
   * The strip along the bottom: surf, sand, a sandstone bluff with ice plant,
   * century plants and fan palms (Southern California). Set to false for
   * open sea right down to the bottom edge, or redraw it in
   * src/screen/scene.ts, in drawForeground().
   */
  foreground: true,

  // -------------------------------------------------------------------------
  // 4. THE LAND ON YOUR HORIZON
  // -------------------------------------------------------------------------

  /**
   * Headlands and islands as they stand along your horizon, each placed by its
   * true compass bearing from where you stand. Use [] for an empty horizon.
   * To find a bearing: any chart or map app that measures bearing from a point.
   */
  horizonLand: [
    {
      name: "La Jolla", nameBearing: 169.5, nameLift: 30, tone: "near",          // the point below Mount Soledad, 19 nm
      skyline: [[166, 16], [167.5, 13], [168.5, 9], [169.4, 5], [170.4, 0]],
    },
    {
      name: "San Clemente I.", nameBearing: 255.6, nameLift: 25, tone: "far",    // about 60 nm; seen on clear days only
      skyline: [[247.9, 0], [249, 2], [251, 4], [253.8, 5], [256.5, 4], [259.6, 3], [262.3, 2], [263.4, 0]],
    },
    {
      name: "Catalina", nameBearing: 284, nameLift: 26, tone: "far",             // about 55 nm; seen on clear days only
      skyline: [[280.5, 0], [281.3, 3], [282.6, 6], [284.2, 5], [285.6, 4], [286.6, 2], [287.1, 4], [287.6, 0]],
    },
    {
      name: "", nameBearing: 0, nameLift: 0, tone: "far",                        // Newport and Laguna, 30 to 40 nm
      skyline: [[314.6, 0], [315.5, 3], [316.6, 5], [317.5, 4], [318.2, 6]],
    },
    {
      name: "Dana Pt", nameBearing: 320, nameLift: 36, tone: "near",             // Dana Point, San Onofre, then Oceanside close in
      skyline: [[317.8, 0], [318.6, 5], [320, 7], [321.5, 10], [323, 13], [324.2, 11], [325.5, 8], [327, 6], [328.5, 5]],
    },
  ] as HorizonLand[],

  // -------------------------------------------------------------------------
  // 5. YOUR SHORELINE
  // -------------------------------------------------------------------------

  /**
   * The mainland shore near you as [latitude, longitude] points, in order
   * along the coast. It is used for one thing: a vessel is hidden when the
   * straight line from you to it crosses this line (so harbours, bays and
   * anything behind a headland stay off the screen).
   *
   * `npm run coast -- <lat> <lon>` prints this list for any coast from public
   * data (Natural Earth 1:10m, public domain, good to about half a mile).
   * This one runs 60 nautical miles each way from Tamarack, south to north:
   * from below the Mexican border to Santa Monica Bay.
   */
  coast: [
      [32.2194, -116.9227], [32.2338, -116.9334], [32.2470, -116.9483], [32.2566, -116.9667], [32.2651, -117.0099],
      [32.2769, -117.0250], [32.3695, -117.0735], [32.4049, -117.0886], [32.4376, -117.1073], [32.4545, -117.1184],
      [32.4719, -117.1212], [32.4906, -117.1234], [32.5129, -117.1245], [32.5241, -117.1242], [32.5395, -117.1261],
      [32.5681, -117.1322], [32.5929, -117.1339], [32.6158, -117.1370], [32.6463, -117.1498], [32.6695, -117.1664],
      [32.6827, -117.1884], [32.6847, -117.2240], [32.6972, -117.2262], [32.7066, -117.2200], [32.7134, -117.2058],
      [32.7137, -117.1910], [32.7059, -117.1879], [32.6988, -117.1681], [32.6838, -117.1642], [32.6724, -117.1559],
      [32.6531, -117.1428], [32.6310, -117.1313], [32.6068, -117.1241], [32.6003, -117.1151], [32.6068, -117.1034],
      [32.6205, -117.1023], [32.6526, -117.1199], [32.6706, -117.1190], [32.6898, -117.1332], [32.6943, -117.1463],
      [32.7068, -117.1666], [32.7150, -117.1773], [32.7267, -117.1746], [32.7253, -117.2099], [32.7186, -117.2242],
      [32.7072, -117.2378], [32.6696, -117.2366], [32.6746, -117.2453], [32.6914, -117.2553], [32.7017, -117.2575],
      [32.7465, -117.2547], [32.7635, -117.2539], [32.7842, -117.2576], [32.8228, -117.2788], [32.8377, -117.2836],
      [32.8511, -117.2738], [32.8470, -117.2660], [32.8541, -117.2599], [32.8851, -117.2536], [32.9090, -117.2581],
      [32.9935, -117.2748], [33.0072, -117.2796], [33.0239, -117.2860], [33.0359, -117.2981], [33.1085, -117.3222],
      [33.1659, -117.3619], [33.3352, -117.5088], [33.3904, -117.5963], [33.4420, -117.6544], [33.4523, -117.6707],
      [33.4748, -117.7152], [33.4848, -117.7352], [33.5294, -117.7765], [33.5617, -117.8246], [33.5929, -117.8803],
      [33.6079, -117.9302], [33.6360, -117.9785], [33.7310, -118.0905], [33.7436, -118.1174], [33.7588, -118.1526],
      [33.7633, -118.1736], [33.7575, -118.1855], [33.7640, -118.1990], [33.7638, -118.2072], [33.7523, -118.1925],
      [33.7415, -118.1866], [33.7324, -118.1852], [33.7317, -118.1929], [33.7393, -118.2025], [33.7466, -118.2027],
      [33.7423, -118.2097], [33.7490, -118.2138], [33.7709, -118.2215], [33.7691, -118.2307], [33.7676, -118.2403],
      [33.7637, -118.2501], [33.7654, -118.2546], [33.7604, -118.2604], [33.7536, -118.2695], [33.7566, -118.2768],
      [33.7503, -118.2738], [33.7387, -118.2783], [33.7238, -118.2745], [33.7153, -118.2722], [33.7162, -118.2824],
      [33.7117, -118.2817], [33.7077, -118.2761], [33.7080, -118.2827], [33.7032, -118.2913], [33.7098, -118.3009],
      [33.7140, -118.3175],
  ] as [latitude: number, longitude: number][],
};

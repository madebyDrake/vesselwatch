#!/usr/bin/env python3
"""
Work out the shoreline and the seaward bearing for a new viewpoint.

    npm run coast -- 50.3656 -4.1420          (or: python3 tools/make-coast.py LAT LON)
    npm run coast -- 50.3656 -4.1420 --reach 40

Prints two things to paste into src/config.ts:

  * centreBearing: the direction square to the coast near you, facing the sea
  * coast: the shore within --reach nautical miles (default 60), as [lat, lon] points

It uses Natural Earth's 1:10m land outline (public domain), downloaded once into
tools/.cache/. That data is coarse, good to about half a mile, which is enough
to hide harbours and whatever lies behind a headland. Small islands are ignored.
Needs only Python 3; no packages.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.request
from pathlib import Path

SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"
CACHE = Path(__file__).resolve().parent / ".cache" / "ne_10m_land.geojson"


def land_rings():
    if not CACHE.exists():
        print(f"Downloading the land outline (about 10 MB) to {CACHE} ...", file=sys.stderr)
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(SOURCE, CACHE)
    for feature in json.loads(CACHE.read_text())["features"]:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        for polygon in polygons:
            yield polygon[0]            # the outer ring: [lon, lat] pairs


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("lat", type=float, help="latitude of the viewpoint, decimal degrees")
    parser.add_argument("lon", type=float, help="longitude of the viewpoint, decimal degrees (west is negative)")
    parser.add_argument("--reach", type=float, default=60, help="how far along the coast to go, nautical miles (default 60)")
    args = parser.parse_args()
    lat0, lon0 = args.lat, args.lon
    k = math.cos(math.radians(lat0))

    def offset(lon, lat):               # nautical miles east and north of the viewpoint
        d = (lon - lon0 + 540) % 360 - 180
        return d * 60 * k, (lat - lat0) * 60

    # The ring with the vertex nearest the viewpoint is your shore.
    best = None
    for ring in land_rings():
        for i, (lon, lat) in enumerate(ring):
            if abs(lat - lat0) > 2:
                continue
            e, n = offset(lon, lat)
            d = math.hypot(e, n)
            if best is None or d < best[0]:
                best = (d, ring, i)
    if best is None or best[0] > 30:
        sys.exit("No coast within 30 nautical miles of that position. Check the sign of the longitude (west is negative).")
    _, ring, nearest = best
    if ring[0] == ring[-1]:
        ring = ring[:-1]
    count = len(ring)

    def run(step):                      # walk along the shore from the nearest vertex until out of reach
        picked, i = [], nearest
        for _ in range(count):
            i = (i + step) % count
            if math.hypot(*offset(*ring[i])) > args.reach:
                break
            picked.append(ring[i])
        return picked

    shore = list(reversed(run(-1))) + [ring[nearest]] + run(+1)
    if shore[0][1] > shore[-1][1]:
        shore.reverse()                 # south to north, for readability

    # The lie of the coast close to the viewpoint: a line through the shore points within 8 nm.
    close = [offset(lon, lat) for lon, lat in shore if math.hypot(*offset(lon, lat)) <= 8]
    if len(close) < 2:
        close = sorted((offset(lon, lat) for lon, lat in shore), key=lambda p: math.hypot(*p))[:3]
    (e0, n0), (e1, n1) = close[0], close[-1]
    along = math.degrees(math.atan2(e1 - e0, n1 - n0)) % 360

    def on_land(e, n):                  # is a spot (nm from the viewpoint) inside the land outline?
        lon, lat = lon0 + e / (60 * k), lat0 + n / 60
        inside = False
        for i in range(count):
            (xa, ya), (xb, yb) = ring[i], ring[(i + 1) % count]
            if (ya > lat) != (yb > lat) and lon < xa + (lat - ya) / (yb - ya) * (xb - xa):
                inside = not inside
        return inside

    candidates = [(along + 90) % 360, (along - 90) % 360]
    wet = [b for b in candidates
           if not on_land(3 * math.sin(math.radians(b)), 3 * math.cos(math.radians(b)))]
    seaward = wet[0] if len(wet) == 1 else None

    print()
    print(f"Viewpoint {lat0:.4f}, {lon0:.4f}: the nearest shore point in the data is {best[0]:.1f} nm away.")
    print(f"The coast here runs about {round(along) % 180} / {round(along) % 180 + 180} degrees.")
    if seaward is None:
        print("Could not tell which side is the sea (a spit, an island or an inlet?). Pick centreBearing by eye:")
        print(f"  it is one of {round(candidates[0])} or {round(candidates[1])}.")
    else:
        print("Paste into src/config.ts:")
        print()
        print(f"  centreBearing: {round(seaward)},")
    print()
    print("  coast: [")
    line = "   "
    for lon, lat in shore:
        item = f" [{lat:.4f}, {lon:.4f}],"
        if len(line) + len(item) > 118:
            print(line)
            line = "   "
        line += item
    print(line)
    print("  ] as [latitude: number, longitude: number][],")
    print()
    print(f"{len(shore)} points, {args.reach:g} nm each way. Then empty or redraw `horizonLand` for your own skyline.")


if __name__ == "__main__":
    main()

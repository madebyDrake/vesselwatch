import test from "node:test";
import assert from "node:assert/strict";
import {
  HORIZON_Y, NEAR_Y, WIDTH, hiddenShare, horizonNm, landInTheWay, nmFromShore, searchBox, sightOf, xOfBearing, yOfRange,
} from "../src/view.ts";
import { EXAMPLE_ONLY, EXAMPLE as V } from "./shipped.ts";

test("the horizon from 50 ft is a little over 8 nautical miles away", () => {
  assert.ok(Math.abs(horizonNm(50) - 8.27) < 0.05);
});

test("the middle of the frame faces straight out to sea, and bearings run left to right", () => {
  assert.equal(xOfBearing(V, 248), WIDTH / 2);
  assert.equal(xOfBearing(V, 168), 0);
  assert.equal(xOfBearing(V, 328), WIDTH);
  assert.ok(xOfBearing(V, 200) < xOfBearing(V, 300));
});

test("nearer water is lower on the screen, and the horizon is the top of the sea", () => {
  let last = Infinity;
  for (const nm of [0.25, 0.5, 1, 2, 4, 8]) {
    const y = yOfRange(V, nm);
    assert.ok(y < last, `${nm} nm should sit above the mark before it`);
    last = y;
  }
  assert.equal(Math.round(yOfRange(V, 0.25)), NEAR_Y);
  assert.equal(yOfRange(V, 8.3), HORIZON_Y);
  assert.equal(yOfRange(V, 20), HORIZON_Y);
});

test("a ship past the horizon is hidden from the waterline up", () => {
  assert.equal(hiddenShare(V, 5, 100), 0);
  const at15 = hiddenShare(V, 15, 150), at20 = hiddenShare(V, 20, 150);
  assert.ok(at15 > 0 && at15 < at20 && at20 < 1);
  assert.equal(hiddenShare(V, 30, 60), 1);
});

test("bearing and range to a known public place: La Jolla Cove is about 18 nm, a little east of south", () => {
  const s = sightOf(V, 32.8504, -117.2713);
  assert.ok(Math.abs(s.rangeNm - 18.4) < 0.4, `${s.rangeNm}`);
  assert.ok(s.bearing > 165 && s.bearing < 171, `${s.bearing}`);
});

test("harbours and bays are behind land; the open sea is not", EXAMPLE_ONLY, () => {
  assert.equal(landInTheWay(V, 32.71, -117.17), true, "San Diego Bay");
  assert.equal(landInTheWay(V, 32.767, -117.235), true, "Mission Bay");
  assert.equal(landInTheWay(V, 33.207, -117.392), true, "Oceanside Harbor");
  assert.ok(nmFromShore(V, 33.46, -117.70) < 0.7, "Dana Point Harbor sits on the shore line");
  assert.ok(nmFromShore(V, 33.05, -117.40) > 3);
  assert.equal(landInTheWay(V, 33.05, -117.40), false, "four miles off Leucadia");
  assert.equal(landInTheWay(V, 32.80, -117.50), false, "off La Jolla, well out");
  assert.equal(landInTheWay(V, 33.25, -117.70), false, "off San Onofre");
});

test("the request to the data service does not carry the exact spot", () => {
  for (const edge of searchBox(V, 34)) assert.equal(edge, Math.round(edge * 100) / 100);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, cleanName } from "../src/classify.ts";
import { fromOpenWaters } from "../src/ais.ts";

const kind = (name: string | null, type: number | null, length: number | null = null) => classify({ name, type, length, mmsi: 1 });

test("names broadcast untidily are tidied", () => {
  assert.equal(cleanName("LEGACY        ?"), "LEGACY");
  assert.equal(cleanName("US GOVT VESSEL------"), "US GOVT VESSEL");
  assert.equal(cleanName('"T E N  II"'), "T E N II");
  assert.equal(cleanName("unavailable"), null);
  assert.equal(cleanName("   "), null);
  assert.equal(cleanName(null), null);
});

test("the AIS ship type gives the kind", () => {
  assert.equal(kind("EVER LAUREL", 71, 335).word, "Cargo ship");
  assert.equal(kind("PACIFIC JEWEL", 80, 228).word, "Tanker");
  assert.equal(kind("WINDSONG", 36, 12).word, "Sailboat");
  assert.equal(kind("SEA STAR", 30, 17).word, "Fishing boat");
  assert.equal(kind("DELTA BILLIE", 52, 30).word, "Tug");
  assert.equal(kind("SD PILOTBOAT", 50, 15).word, "Pilot boat");
  assert.equal(kind("BIG ONE", 60, 330).word, "Cruise ship");
  assert.equal(kind("WILDCARD 95", 60, 25).word, "Passenger boat");
  assert.equal(kind("BLUE HORIZON", 37, 21).word, "Pleasure craft");
});

test("the name settles it where the type is vague, as on real traffic off San Diego", () => {
  assert.equal(kind("WARSHIP", 90, 155).cls, "warship");                 // broadcast as type 90, "other"
  assert.equal(kind("US GOVT VESSEL", 35, null).cls, "warship");
  assert.equal(kind("0437(RHIB)", 35, 16).word, "Military RHIB");
  assert.equal(kind("R/V BENTHIC CAT", 90, 13).cls, "research");
  assert.equal(kind("S/V GCAPTAIN", 37, 13).cls, "sail");
  assert.equal(kind("USCGC BENJAMIN BOTTOMS", 90, 47).word, "Coast Guard");
});

test("with no type and no telling name, size decides", () => {
  assert.equal(kind("MYSTERY", null, 180).cls, "cargo");
  assert.equal(kind(null, null, 9).cls, "small");
  assert.equal(kind(null, null, null).word, "Vessel");
});

test("an answer from the data service is read into vessels", () => {
  const body = JSON.parse(readFileSync(new URL("./fixtures/openwaters-sample.json", import.meta.url), "utf8"));
  const vessels = fromOpenWaters(body);
  assert.equal(vessels.length, 9, "the buoy is not a vessel");
  const legacy = vessels.find((v) => v.mmsi === 367999004)!;
  assert.equal(legacy.name, "LEGACY");
  assert.equal(legacy.sog, null, "102.3 knots means 'not available'");
  assert.equal(legacy.heading, null, "511 means 'not available'");
  assert.equal(legacy.cog, null, "360 means 'not available'");
  const hornblower = vessels.find((v) => v.mmsi === 366970120)!;
  assert.equal(hornblower.navStatus, 5);
  assert.equal(hornblower.seen, Date.parse("2026-12-10T22:13:56Z"));
  assert.throws(() => fromOpenWaters({ error: "nope" }));
});

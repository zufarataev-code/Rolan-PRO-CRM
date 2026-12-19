import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  findAddressSuggestions,
  fromNominatim,
  fromPhoton,
  joinAddress,
  rankSuggestions,
  splitAddress,
} from "./address-suggest";
import { addressPartsFor, storedAddressParts } from "./quick-project";

// Owner, 2026-12-17: «364… умный поиск опять не работает» — one smart line, then Street / Apt / City / State / ZIP.

test("a typed one-line address is laid out into its fields", () => {
  assert.deepEqual(splitAddress("364  North McCadden Place Los Angeles CA 90004"), {
    street: "364 North McCadden Place", unit: "", city: "Los Angeles", state: "CA", zip: "90004",
  });
  assert.deepEqual(splitAddress("1200 Ventura Blvd, Apt 5, Sherman Oaks, CA 91423, USA"), {
    street: "1200 Ventura Blvd", unit: "Apt 5", city: "Sherman Oaks", state: "CA", zip: "91423",
  });
  const short = splitAddress("364 North McCadden");
  assert.equal(short.city, "");
  assert.equal(short.zip, "");
});

test("the fields are put back into one line for the card, the proposal and the map", () => {
  assert.equal(
    joinAddress({ street: "364 N McCadden Pl", unit: "Unit 2", city: "Los Angeles", state: "CA", zip: "90004" }),
    "364 N McCadden Pl, Unit 2, Los Angeles, CA 90004",
  );
});

const photonFeature = (housenumber: string, street: string, city: string, zip: string, lon: number, lat: number) => ({
  properties: { countrycode: "US", housenumber, street, city, state: "California", postcode: zip },
  geometry: { coordinates: [lon, lat] },
});

test("suggestions keep California, drop repeats and put the nearest to Los Angeles first", () => {
  const near = fromPhoton(photonFeature("364", "North McCadden Place", "Los Angeles", "90004", -118.34, 34.08));
  const far = fromPhoton(photonFeature("364", "Main Street", "Sacramento", "95814", -121.49, 38.58));
  assert.equal(near?.state, "CA");
  const ranked = rankSuggestions([far, near, near, null], true);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].city, "Los Angeles");
  const nevada = fromNominatim({ lat: "36.1", lon: "-115.1", address: { house_number: "364", road: "Fremont St", city: "Las Vegas", state: "Nevada", postcode: "89101" } });
  assert.equal(rankSuggestions([nevada], true).length, 0);
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("when the first free service fails, the next one still gives suggestions", async () => {
  const calls: string[] = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const found = await findAddressSuggestions("364 North McCad", {
      fetcher: async (url) => {
        calls.push(url);
        if (url.includes("photon")) return json({}, 503);
        return json([{ lat: "34.08", lon: "-118.34", address: { house_number: "364", road: "North McCadden Place", city: "Los Angeles", state: "California", postcode: "90004" } }]);
      },
    });
    assert.equal(found.length, 1);
    assert.equal(found[0].street, "364 North McCadden Place");
    assert.equal(found[0].zip, "90004");
    assert.equal(calls.length, 2);
    assert.match(calls[0], /photon/);
    assert.match(calls[1], /nominatim/);
  } finally {
    console.warn = warn;
  }
});

test("three digits are enough to start the search, fewer are not", async () => {
  let called = 0;
  const fetcher = async () => { called += 1; return json({ features: [photonFeature("364", "North McCadden Place", "Los Angeles", "90004", -118.34, 34.08)] }); };
  assert.deepEqual(await findAddressSuggestions("36", { fetcher }), []);
  assert.equal(called, 0);
  const found = await findAddressSuggestions("364", { fetcher });
  assert.equal(found[0].city, "Los Angeles");
});

test("a new project keeps the picked fields, and an older one is laid out from its line", () => {
  assert.deepEqual(addressPartsFor("364 N McCadden Pl, Los Angeles, CA 90004", { street: "364 N McCadden Pl", unit: "2", city: "Los Angeles", state: "California", zip: "90004" }), {
    street: "364 N McCadden Pl", unit: "2", city: "Los Angeles", state: "CA", zip: "90004",
  });
  assert.equal(storedAddressParts({ address: "364 North McCadden Place Los Angeles CA 90004" }).zip, "90004");
  assert.equal(storedAddressParts({ address: "whatever", addressCity: "Glendale", addressZip: "91203" }).city, "Glendale");
  // A whole line left in the street field next to a backfilled city/state/ZIP is laid out, not doubled.
  const doubled = storedAddressParts({ addressStreet: "364 N McCadden Pl, Los Angeles, CA 90004", addressCity: "Los Angeles", addressState: "CA", addressZip: "90004" });
  assert.equal(doubled.street, "364 N McCadden Pl");
  assert.equal(doubled.city, "Los Angeles");
  assert.equal(doubled.zip, "90004");
});

test("clearing the smart search line clears the address the form will save", () => {
  const source = readFileSync(new URL("./address-input.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!value\.trim\(\) && joinAddress\(parts\)\) set\(\{ \.\.\.EMPTY_ADDRESS_PARTS \}\)/);
});

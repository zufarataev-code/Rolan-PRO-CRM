import assert from "node:assert/strict";
import test from "node:test";

import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isHighRiskOperationsAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { filmParcelSummary, parseFilmParcel, type HandedParcel } from "./film-parcel-core";

const parcel = (change: Partial<HandedParcel> = {}): HandedParcel => ({
  id: "p1", place: "project", status: "transit", eta: "2027-01-05", etaTime: "", deliveredOn: null, follows: true,
  projects: [{ id: "o1", number: "R-261223-502", install: "2027-01-06", risk: false }], ...change,
});

test("a film parcel is a write tool the owner switches on, and not a blocked money action", () => {
  assert.equal(MCP_TOOLS.find((item) => item.name === "add_film_parcel")?.write, true);
  assert.equal(isOperationsAgentWriteAction("add_film_parcel"), true);
  assert.equal(isHighRiskOperationsAction("add_film_parcel"), false);
  assert.equal(mcpToolListing(false).some((item) => item.name === "add_film_parcel"), false);
  assert.equal(mcpToolListing(true).some((item) => item.name === "add_film_parcel"), true);
});

test("the number is required, projects come as a list and repeat once", () => {
  assert.equal(parseFilmParcel({}).ok, false);
  assert.equal(parseFilmParcel({ tracking: "1Z", projects: "502" }).ok, false);
  assert.deepEqual(parseFilmParcel({ tracking: " 1Z ", projects: ["502", 502, " "] }), { ok: true, tracking: "1Z", projects: ["502"], stock: false });
  assert.deepEqual(parseFilmParcel({ tracking: "1Z", stock: true }), { ok: true, tracking: "1Z", projects: [], stock: true });
});

test("the answer gives the day, or says honestly why there is none", () => {
  assert.equal(filmParcelSummary(parcel()), "The parcel is saved for project R-261223-502; arrives on 2027-01-05.");
  assert.match(filmParcelSummary(parcel({ eta: null })), /keeps asking/);
  assert.match(filmParcelSummary(parcel({ eta: null, follows: false })), /no UPS key/);
  assert.match(filmParcelSummary(parcel({ status: "delivered", deliveredOn: "2027-01-04" })), /delivered on 2027-01-04/);
  assert.match(filmParcelSummary(parcel({ place: "stock", projects: [] })), /for the stock/);
  assert.match(filmParcelSummary(parcel({ place: "unsorted", projects: [] })), /no project yet/);
  assert.match(filmParcelSummary(parcel({ projects: [{ id: "o1", number: "R-261223-502", install: "2027-01-05", risk: true }] })), /Too late for the installation: R-261223-502/);
});

import assert from "node:assert/strict";
import test from "node:test";

import { cleanTracking, EMPTY_PARCEL, isUpsSender, isUpsTracking, projectsByNumber, projectsNamed, readUpsLetter, senderNotForged, shippingRequest, trackingNumbersIn, withNews, type NamedProject } from "./core";

// The wording is UPS's own, the numbers and the senders are made up.
const TRACK = "1Z999AA10123456784";
const OTHER = "1Z12345E1512345676";
const at = (day: string) => new Date(`${day}T18:00:00Z`);
const letter = (subject: string, body: string, day = "2027-01-02") => readUpsLetter({ subject, body, sentAt: at(day) });

test("a tracking number is told from look-alikes by its check digit", () => {
  assert.equal(isUpsTracking(TRACK), true);
  assert.equal(isUpsTracking(OTHER), true);
  assert.equal(isUpsTracking("1Z999AA10123456785"), false);
  assert.equal(cleanTracking(" 1z 999 aa1 01 2345 6784 "), TRACK);
  assert.equal(cleanTracking("https://www.ups.com"), null);
  assert.deepEqual(trackingNumbersIn(`here ${TRACK}, and again ${TRACK.toLowerCase()} and 1Z999AA10123456785`), [TRACK]);
});

test("only UPS's own notices are read, and a letter that pretends to be from UPS is not", () => {
  assert.equal(isUpsSender("pkginfo@ups.com"), true);
  assert.equal(isUpsSender("ups@emails.ups.com"), false);
  assert.equal(isUpsSender("pkginfo@ups.com.example"), false);
  assert.equal(senderNotForged({ "Authentication-Results": "mx.google.com; dkim=pass header.i=@ups.com; dmarc=pass" }), true);
  assert.equal(senderNotForged({ "Authentication-Results": "mx.google.com; dkim=fail; dmarc=fail (p=REJECT)" }), false);
  assert.equal(senderNotForged({}), true);
});

test("the ship notice of an American supplier", () => {
  const news = letter(`UPS Ship Notification, Tracking Number ${TRACK}`, `! To get an estimated delivery time for most UPS packages, click Continue\n\nYou have a package coming.\n\nScheduled Delivery Date: Tuesday, 01/05/2027\n\nhttps://www.ups.com/track?loc=en_US&tracknum=${TRACK}&action=changedelivery\n\nThis message was sent to you at the request of Film Factory Inc. to notify you that the shipment information below has been transmitted to UPS.\n\nShipment Details\n\nFrom: FILM FACTORY INC\n\nTracking Number: ${TRACK}\n\nUPS Service: UPS GROUND\n\nNumber of Packages: 1`);
  assert.ok(news);
  assert.equal(news.tracking, TRACK);
  assert.equal(news.status, "label");
  assert.equal(news.eta, "2027-01-05");
  assert.equal(news.shipper, "FILM FACTORY INC");
});

test("the delivered notice carries the supplier's references", () => {
  const news = letter(`UPS Delivery Notification, Tracking Number ${TRACK}`, `, your package has been delivered.\n\nDelivery Date: Tuesday, 01/05/2027\n\nDelivery Time: 1:49 PM\n\nLeft At: FRONT DESK\n\nFILM FACTORY INC\n\nTracking Number: ${TRACK}\n\nNumber of Packages: 1\n\n UPS Ground\n\nPackage Weight: 5.0 LBS\n\nReference Number: 35-000021/20530000\nReference Number: R-261223-502\n\n(C) 2027 United Parcel Service of America, Inc.`, "2027-01-05");
  assert.ok(news);
  assert.equal(news.status, "delivered");
  assert.equal(news.deliveredOn, "2027-01-05");
  assert.deepEqual(news.references, ["35-000021/20530000", "R-261223-502"]);
});

test("the letters of a parcel from abroad, as the CRM turns their HTML into text", () => {
  const body = (line: string, when: string, from = "FAR FILM CO., LTD") => ` ${line} From  ${from}   Get notifications for UPS packages coming to you.  ${when}  Track Your Package   ›  Change Delivery UPS Worldwide Express Saver®  ${TRACK}  You will be prompted to accept Terms`;
  const shipped = letter("Your Package Has Shipped", body("Your package is on the way!", "Estimated Delivery  Tuesday 01/05/2027 \n by 9:00 PM"));
  assert.deepEqual([shipped?.status, shipped?.eta, shipped?.etaTime, shipped?.shipper], ["transit", "2027-01-05", "до 21:00", "FAR FILM CO., LTD"]);
  assert.equal(letter("Your Package is Ready for Customs", body("We're preparing your package for Clearance.", "Estimated Delivery  Tuesday 01/05/2027 by 9:00 PM"))?.status, "customs");
  assert.equal(letter("Your Package Has Cleared Customs", body("Your package cleared customs and is on its way!", "Estimated Delivery Tuesday 01/05/2027 between 1:30 PM - 4:30 PM"))?.etaTime, "13:30–16:30");
  const moved = letter("UPS Update: Package Delivery Date Rescheduled", body("Your delivery has been rescheduled.", "Rescheduled Delivery  Thursday 01/07/2027 by 9:00 PM"));
  assert.deepEqual([moved?.status, moved?.eta], ["delayed", "2027-01-07"]);
  const today = letter("Your Package Is Still Arriving Today!", ` UPS We'll deliver today, just a little later than expected. From FAR FILM CO.,LTD Track Your Package › UPS Worldwide Express Saver® ${TRACK}`, "2027-01-07");
  assert.deepEqual([today?.status, today?.eta], ["today", "2027-01-07"]);
  const here = letter("UPS Update: Package Delivered", ` Your package was delivered. From FAR FILM CO., LTD Delivered  Thursday 01/07/2027  2:15 PM Track Your Package › ${TRACK}`, "2027-01-07");
  assert.deepEqual([here?.status, here?.deliveredOn, here?.shipper], ["delivered", "2027-01-07", "FAR FILM CO., LTD"]);
});

test("a UPS letter without a number is not about a parcel", () => {
  assert.equal(letter("UPS Identity Verification", "Here's the PIN to use for verifying your identity."), null);
});

test("a moved day is remembered; an old letter read late does not bring the old day back", () => {
  const first = withNews(EMPTY_PARCEL, letter("Your Package Has Shipped", `From A CO Estimated Delivery Tuesday 01/05/2027 ${TRACK}`, "2027-01-01")!, at("2027-01-01"));
  assert.equal(first.movedFrom, null);
  const second = withNews(first, letter("Rescheduled", `Rescheduled Delivery Thursday 01/07/2027 ${TRACK}`, "2027-01-03")!, at("2027-01-03"));
  assert.deepEqual([second.eta, second.movedFrom, second.movedAt?.toISOString()], ["2027-01-07", "2027-01-05", "2027-01-03T18:00:00.000Z"]);
  const late = withNews(second, letter("Your Package Has Shipped", `From A CO Estimated Delivery Tuesday 01/05/2027 ${TRACK}`, "2027-01-01")!, at("2027-01-04"));
  assert.equal(late.eta, "2027-01-07");
  const done = withNews(second, letter("Delivered", `Your package was delivered. Delivered Thursday 01/07/2027 ${TRACK}`, "2027-01-07")!, at("2027-01-07"));
  assert.equal(done.status, "delivered");
  assert.equal(withNews(done, letter("x", `Your package is on the way! Estimated Delivery Friday 01/08/2027 ${TRACK}`, "2027-01-08")!).status, "delivered");
});

const projects: NamedProject[] = [
  { id: "a", number: "R-261223-502", open: true }, { id: "b", number: "R-261225-511", open: true }, { id: "c", number: "R-261225-513", open: false },
  { id: "d", number: "R-261209-448", open: true }, { id: "e", number: "R-261209-448", open: true },
];

test("projects are found by the numbers a supplier writes, several at once too", () => {
  assert.deepEqual(projectsNamed("Shipped today for R-261223-502 and R-261225-511", projects).ids, ["a", "b"]);
  assert.deepEqual(projectsNamed("Tracking for projects 502, 511 is below", projects).ids, ["a", "b"]);
  assert.deepEqual(projectsNamed("PO #502", projects).ids, ["a"]);
  assert.deepEqual(projectsNamed("Reference 502", projects).ids, ["a"]);
  assert.deepEqual(projectsNamed("это на проекты 502 и 511", projects).ids, ["a", "b"]);
});

test("the CRM does not guess: bare numbers, shop orders, closed projects and doubles", () => {
  assert.deepEqual(projectsNamed("502 Main Street, 511 rolls", projects).ids, []);
  assert.deepEqual(projectsNamed("Order ID: #PO-502-16893136978553788", projects).ids, []);
  assert.deepEqual(projectsNamed("PO 20530502", projects).ids, []);
  assert.deepEqual(projectsNamed("project 513", projects).ids, [], "a finished project is not reopened by a short number");
  assert.deepEqual(projectsNamed("R-261225-513", projects).ids, ["c"]);
  assert.deepEqual(projectsNamed("project 448", projects), { ids: [], unclear: true });
});

test("the line for the supplier names the project and the mailbox, and no price", () => {
  const text = shippingRequest(["R-261223-502"]);
  assert.match(text, /Our project number: R-261223-502/);
  assert.match(text, /UPS reference field/);
  assert.match(text, /info@rolan-pro\.com/);
  assert.match(shippingRequest(["R-1", "R-2"]), /project numbers: R-1, R-2/);
});

test("the owner's own numbers: short for an open project, whole for any, and never a guess", () => {
  const all: NamedProject[] = [
    { id: "a", number: "R-261223-502", open: true }, { id: "b", number: "R-261101-502", open: false }, { id: "c", number: "R-261225-510", open: true }, { id: "d", number: "R-261020-510", open: true },
  ];
  assert.deepEqual(projectsByNumber(["502", "#502", "r-261223-502"], all), { ids: ["a"], unknown: [], several: [] });
  assert.deepEqual(projectsByNumber(["R-261101-502"], all), { ids: ["b"], unknown: [], several: [] });
  assert.deepEqual(projectsByNumber(["510", "999", ""], all), { ids: [], unknown: ["999"], several: ["510"] });
});

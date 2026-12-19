import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  decodePreview,
  resetThumbIndex,
  restoreWorkspaceThumbs,
  stubWorkspaceThumbs,
  THUMB_MIN_LENGTH,
  THUMB_PATH,
  thumbIndex,
} from "./photo-thumbs";
import { receiptUuid } from "../../lib/operations-agent/index";

const picture = (seed: string) => "data:image/jpeg;base64," + Buffer.from(seed.repeat(THUMB_MIN_LENGTH)).toString("base64");

function workspace() {
  return {
    users: [{ id: "u1", photo: picture("face") }],
    orders: [
      {
        id: "o1",
        photos: [
          { id: "p1", url: "/api/v1/files/view?key=a", key: "a", mime: "image/jpeg", dataUrl: picture("one") },
          { id: "p2", dataUrl: picture("no-storage") },
          { id: "p3", url: "/api/v1/files/view?key=c", dataUrl: "data:image/jpeg;base64,AAAA" },
        ],
        filmCard: { media: [{ url: "/api/v1/files/view?key=d", dataUrl: picture("film") }] },
        signature: picture("sign"),
      },
      { id: "o2", photos: [{ id: "p4", url: "/api/v1/files/view?key=a", dataUrl: picture("one") }] },
    ],
  };
}

test("the browser gets previews of stored photos as addresses, and nothing else changes", () => {
  resetThumbIndex();
  const stored = workspace();
  const before = JSON.stringify(stored);
  const index = thumbIndex(stored, 7);
  const sent = stubWorkspaceThumbs(stored, index) as ReturnType<typeof workspace>;

  assert.equal(JSON.stringify(stored), before, "the stored workspace is never changed");
  const [p1, p2, p3] = sent.orders[0].photos;
  assert.match(p1.dataUrl, new RegExp("^" + THUMB_PATH + "[A-Za-z0-9_-]{43}$"));
  assert.equal(p1.url, stored.orders[0].photos[0].url);
  assert.equal(p2.dataUrl, stored.orders[0].photos[1].dataUrl, "a photo with no stored file stays inside");
  assert.equal(p3.dataUrl, stored.orders[0].photos[2].dataUrl, "a tiny preview is not worth a request");
  assert.match(sent.orders[0]!.filmCard!.media[0]!.dataUrl, new RegExp("^" + THUMB_PATH));
  assert.equal(sent.orders[0].signature, stored.orders[0].signature, "signatures stay inside");
  assert.equal(sent.users[0].photo, stored.users[0].photo, "employee portraits stay inside");
  assert.equal(sent.orders[1].photos[0].dataUrl, p1.dataUrl, "the same picture has the same address");
  assert.ok(before.length - JSON.stringify(sent).length > 2.9 * picture("one").length, "three stored previews leave the download");
});

test("a save puts every address back to the stored preview, byte for byte", () => {
  resetThumbIndex();
  const stored = workspace();
  const index = thumbIndex(stored, 8);
  const browser = JSON.parse(JSON.stringify(stubWorkspaceThumbs(stored, index))) as ReturnType<typeof workspace>;
  browser.orders[0].photos.push({ id: "p5", url: "/x", key: "x", mime: "image/jpeg", dataUrl: picture("new") });
  browser.orders[1].photos[0].id = "p4-moved";

  const { payload, missing } = restoreWorkspaceThumbs(browser, thumbIndex(stored, 8));
  const saved = payload as ReturnType<typeof workspace>;
  assert.deepEqual(missing, []);
  assert.equal(saved.orders[0].photos[0].dataUrl, stored.orders[0].photos[0].dataUrl);
  assert.equal(saved.orders[0]!.filmCard!.media[0]!.dataUrl, stored.orders[0]!.filmCard!.media[0]!.dataUrl);
  assert.equal(saved.orders[1].photos[0].dataUrl, stored.orders[0].photos[0].dataUrl);
  assert.equal(saved.orders[1].photos[0].id, "p4-moved");
  assert.equal(saved.orders[0].photos[3].dataUrl, picture("new"), "a new photo arrives whole");
  assert.ok(!JSON.stringify(saved).includes(THUMB_PATH));
});

test("an address with no stored preview is reported and left as it is", () => {
  resetThumbIndex();
  const unknown = THUMB_PATH + "x".repeat(43);
  const { payload, missing } = restoreWorkspaceThumbs({ orders: [{ photos: [{ dataUrl: unknown }] }] }, thumbIndex(workspace(), 9));
  assert.deepEqual(missing, [unknown]);
  assert.deepEqual(payload, { orders: [{ photos: [{ dataUrl: unknown }] }] });
});

test("the index of a revision is built once and fingerprints carry over to the next revision", () => {
  resetThumbIndex();
  const first = thumbIndex(workspace(), 10);
  assert.equal(thumbIndex({}, 10), first, "same revision: the same index, the workspace is not walked again");
  const second = thumbIndex(workspace(), 11);
  assert.notEqual(second, first);
  assert.deepEqual([...second.byHash.keys()].sort(), [...first.byHash.keys()].sort());
});

test("a preview is served as its own picture", () => {
  const preview = decodePreview("data:image/png;base64," + Buffer.from("png-bytes").toString("base64"));
  assert.equal(preview?.type, "image/png");
  assert.equal(preview?.body.toString(), "png-bytes");
  assert.equal(decodePreview("data:text/html;base64,AAAA"), null);
  assert.equal(decodePreview("data:image/svg+xml;base64,AAAA"), null, "an SVG can carry a script");
});

test("an SVG preview stays inside the workspace and the preview address never runs a script", () => {
  resetThumbIndex();
  const svg = "data:image/svg+xml;base64," + Buffer.from("<svg><script>x</script></svg>".repeat(THUMB_MIN_LENGTH)).toString("base64");
  const stored = { orders: [{ id: "o1", photos: [{ id: "p1", url: "/api/v1/files/view?key=s", dataUrl: svg }] }] };
  const sent = stubWorkspaceThumbs(stored, thumbIndex(stored, 11)) as typeof stored;
  assert.equal(sent.orders[0]!.photos[0]!.dataUrl, svg);
  const route = readFileSync("app/api/v1/legacy-crm/thumb/[hash]/route.ts", "utf8");
  assert.match(route, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.match(route, /entry\.index\.catch\(\(\) => \{\s*if \(loading === entry\) loading = null;/, "a failed read is retried");
});

test("the browser read and the save both go through the preview addresses", () => {
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(route, /stubWorkspaceThumbs\(data\.payload, index\)/);
  assert.match(route, /body\.payload = restoreWorkspaceThumbs\(body\.payload, thumbIndex\(currentWorkspace\.payload, currentWorkspace\.revision\)\)\.payload;\s*if \(!validateLegacyPayload\(body\.payload\)\) \{[\s\S]*?\}\s*const payload = sanitizeLegacyPayload\(body\.payload\);/);
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /if \(sourceDataUrl && !sourceDataUrl\.startsWith\('data:'\)\)/);
});

test("an agent receipt keeps only database ids in its id columns", () => {
  assert.equal(receiptUuid("5beab09c-9b78-439c-8c97-d2621df96e32"), "5beab09c-9b78-439c-8c97-d2621df96e32");
  assert.equal(receiptUuid("o1712345678"), null);
  assert.equal(receiptUuid("INV-204"), null);
  assert.equal(receiptUuid(undefined), null);
});

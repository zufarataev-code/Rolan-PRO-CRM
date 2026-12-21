import assert from "node:assert/strict";
import test from "node:test";
import { approvedDocumentLinks } from "./links";

test("the registry accepts only curated links to Docs and Drive, not public or lookalike destinations", () => {
  const good = { title: "Work folder", url: "https://drive.google.com/drive/folders/FakeId" };
  assert.deepEqual(approvedDocumentLinks(JSON.stringify([
    good,
    { title: "lookalike", url: "https://drive.google.com.other.test/drive/folders/FakeId" },
    { title: "insecure", url: "http://drive.google.com/drive/folders/FakeId" },
    { title: "weird", url: "https://user@drive.google.com/drive/folders/FakeId" },
  ])), [good]);
  assert.deepEqual(approvedDocumentLinks("nope"), []);
});

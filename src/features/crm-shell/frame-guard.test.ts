import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { FRAME_GUARD_SCRIPT } from "./frame-guard";

type Run = { replaced: string[]; hidden: boolean };

function run(options: { framed: boolean; topOrigin?: string; crossOrigin?: boolean; href?: string }): Run {
  const result: Run = { replaced: [], hidden: false };
  const href = options.href ?? "https://crm.example/login";
  const self: Record<string, unknown> = { location: { origin: "https://crm.example", href } };
  const top = options.framed
    ? {
        get location() {
          if (options.crossOrigin) throw new Error("SecurityError");
          return { origin: options.topOrigin ?? "https://crm.example", replace: (url: string) => result.replaced.push(url) };
        },
      }
    : self;
  self.self = self;
  self.top = top;
  const documentElement = { style: { set visibility(value: string) { result.hidden = value === "hidden"; } } };
  vm.runInNewContext(FRAME_GUARD_SCRIPT, { window: self, document: { documentElement } });
  return result;
}

test("a sign-in page opened inside a CRM frame takes the whole window instead of nesting", () => {
  const result = run({ framed: true });
  assert.deepEqual(result.replaced, ["https://crm.example/login"]);
  assert.equal(result.hidden, true);
});

test("/crm loaded inside the working frame after signing in there moves to the whole window", () => {
  assert.deepEqual(run({ framed: true, href: "https://crm.example/crm" }).replaced, ["https://crm.example/crm"]);
});

test("a page that is the whole window stays where it is", () => {
  const result = run({ framed: false });
  assert.deepEqual(result.replaced, []);
  assert.equal(result.hidden, false);
});

test("a frame on another site (proposal on the company website) is left alone", () => {
  assert.deepEqual(run({ framed: true, crossOrigin: true }).replaced, []);
  assert.deepEqual(run({ framed: true, topOrigin: "https://rolan-pro.com" }).replaced, []);
});

test("the guard is the first thing in <head> of every Next.js page, and not on the working CRM page", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /<head>\s*\{\/\*[^]*?\*\/\}\s*<script id="rolanpro-frame-guard" dangerouslySetInnerHTML=\{\{ __html: FRAME_GUARD_SCRIPT \}\} \/>/);
  const legacyRoute = readFileSync("app/legacy-crm/route.ts", "utf8");
  assert.doesNotMatch(legacyRoute, /FRAME_GUARD_SCRIPT|rolanpro-frame-guard/);
});

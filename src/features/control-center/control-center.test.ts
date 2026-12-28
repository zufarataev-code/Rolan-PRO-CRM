import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { checkServiceKey } from "./check";
import { EXTERNAL_SERVICES, externalService, keyHint, logEntry, readKeyFields, SERVICE_GROUPS } from "./services";

const read = (path: string) => readFileSync(path, "utf8");
const FAKE = "example-value-only-9876";
const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  (async () => new Response(JSON.stringify(body), { status, headers })) as unknown as typeof fetch;

test("the registry holds the owner's outside services and nothing of the former screen", () => {
  const ids = EXTERNAL_SERVICES.map((service) => service.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["twilio", "whatsapp", "zadarma", "meta", "github", "cloudflare"]) assert.ok(ids.includes(id as (typeof ids)[number]), id);
  for (const service of EXTERNAL_SERVICES) {
    assert.ok(SERVICE_GROUPS.some((group) => group.id === service.group), service.id);
    // The owner sees the least rights and the way to the key before he makes it.
    if (service.fields.length) assert.ok(service.rights.length && service.steps.length && service.keyPage, `${service.id} needs rights, steps and a page`);
    else assert.ok(service.note, `${service.id} needs a word why there is no key`);
  }
  assert.doesNotMatch(JSON.stringify(EXTERNAL_SERVICES), /bank|chase|bmo|пароль|доска|карта проекта/i);
});

test("a pasted key is trimmed and checked, and an error never repeats it", () => {
  const cloudflare = externalService("cloudflare")!;
  assert.deepEqual(readKeyFields(cloudflare, { token: ` ${FAKE}\n` }), { values: { token: FAKE } });
  for (const bad of [{}, { token: "" }, { token: "short" }, { token: `${FAKE} ${FAKE}` }, { token: 5 }, null]) {
    const result = readKeyFields(cloudflare, bad);
    assert.ok("error" in result);
    assert.ok(!result.error.includes(FAKE) && !result.error.includes("short"));
  }
  assert.ok("error" in readKeyFields(externalService("whatsapp")!, { token: FAKE }));
  assert.equal(externalService("bank"), null);
});

test("only the last four characters of the secret leave the server, never of a file", () => {
  assert.equal(keyHint(externalService("cloudflare")!, { token: FAKE }), "9876");
  assert.equal(keyHint(externalService("twilio")!, { account_sid: "AC1", key_sid: "SK1", key_secret: "example-secret-4321" }), "4321");
  assert.equal(keyHint(externalService("google_ads")!, { json: `{"private_key":"${FAKE}"}` }), "");
  assert.equal(keyHint(externalService("cloudflare")!, { token: "tiny" }), "");
});

test("a refused key, a working key and a silent service are told apart", async () => {
  assert.equal((await checkServiceKey("digitalocean", { token: FAKE }, answer(401, {}))).ok, false);
  assert.equal((await checkServiceKey("digitalocean", { token: FAKE }, answer(403, {}))).ok, true);
  assert.equal((await checkServiceKey("digitalocean", { token: FAKE }, answer(500, {}))).ok, null);
  assert.equal((await checkServiceKey("meta", { token: FAKE }, answer(400, { error: { code: 190 } }))).ok, false);
  assert.match((await checkServiceKey("meta", { token: FAKE }, answer(200, { data: [{ permission: "ads_read", status: "granted" }] }))).note, /только видеть/);

  const cloudflare = await checkServiceKey("cloudflare", { token: FAKE }, answer(200, { result: { status: "active", expires_on: "2027-12-28T00:00:00Z" } }));
  assert.equal(cloudflare.ok, true);
  assert.equal(cloudflare.expires_at?.toISOString(), "2027-12-28T00:00:00.000Z");
  assert.equal((await checkServiceKey("cloudflare", { token: FAKE }, answer(200, { result: { status: "disabled" } }))).ok, false);
  const github = await checkServiceKey("github", { token: FAKE }, answer(200, {}, { "github-authentication-token-expiration": "2027-03-01 10:00:00 UTC" }));
  assert.equal(github.expires_at?.toISOString(), "2027-03-01T10:00:00.000Z");

  // Clients pay by the Stripe key: no rights to checkout is a refusal, not «few rights».
  assert.equal((await checkServiceKey("stripe", { token: FAKE }, answer(200, { data: [] }))).ok, true);
  assert.equal((await checkServiceKey("stripe", { token: FAKE }, answer(401, {}))).ok, false);
  assert.equal((await checkServiceKey("stripe", { token: FAKE }, answer(403, {}))).ok, false);

  const broken = await checkServiceKey("openai", { token: FAKE }, (async () => { throw new Error(`failed with ${FAKE}`); }) as unknown as typeof fetch);
  assert.equal(broken.ok, null);
  assert.ok(!broken.note.includes(FAKE));
});

test("the check only reads, goes to the service itself and follows no redirect", async () => {
  for (const service of EXTERNAL_SERVICES.filter((item) => item.fields.length)) {
    const values = Object.fromEntries(service.fields.map((field) => [field.name, "0123456789abcdef0123"]));
    await checkServiceKey(service.id, values, (async (url: string, init: RequestInit) => {
      assert.match(url, /^https:\/\/(api\.cloudflare\.com|api\.digitalocean\.com|api\.github\.com|graph\.facebook\.com|api\.openai\.com|api\.anthropic\.com|api\.twilio\.com|api\.zadarma\.com|api\.stripe\.com)\//);
      assert.equal(init.method ?? "GET", "GET");
      assert.equal(init.redirect, "manual");
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch);
  }
});

test("the log names the action and its result, without the client or the key", () => {
  const created_at = new Date("2026-12-28T20:00:00Z");
  const row = logEntry({ activity_id: "1", action_key: "operations_agent.request", metadata: { action: "update_crm_project", status: "succeeded", source: "claude", input: "Client name" }, created_at });
  assert.deepEqual(row, { id: "1", who: "Claude", what: "Изменил проект", status: "done", at: "2026-12-28T20:00:00.000Z" });
  const saved = logEntry({ activity_id: "2", action_key: "service_key.saved", metadata: { service: "cloudflare", hint: "9876" }, created_at });
  assert.equal(saved.what, "Поставил ключ: Cloudflare");
  assert.equal(logEntry({ activity_id: "3", action_key: "operations_agent.request", metadata: null, created_at }).status, "waiting");
});

test("the page and its API are the owner's alone, and a key has no way back out", () => {
  const page = read("app/crm/control-center/page.tsx");
  assert.match(page, /session\.preview \|\| !session\.roles\.includes\(ROLE_CODES\.OWNER\)\) redirect\("\/crm"\)/);
  const route = read("app/api/v1/control-center/route.ts");
  assert.match(route, /requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/);
  assert.match(route, /viaApiKey/);
  assert.match(route, /session\.preview/);
  assert.equal(route.match(/await owner\(request\)/g)?.length, 3, "every method asks for the owner");
  assert.doesNotMatch(route, /getServiceKey|decryptBankSecret/);

  const store = read("src/features/control-center/store.ts");
  assert.match(store, /secret_encrypted: encryptBankSecret\(/);
  assert.equal(store.match(/decryptBankSecret\(/g)?.length, 1, "decrypted only for the CRM's own calls");
  assert.doesNotMatch(store, /console\./);
  assert.doesNotMatch(read("src/features/control-center/screen.tsx"), /console\.|localStorage|sessionStorage/);
  // The key clients pay by is replaced only after Stripe accepted the new one.
  assert.ok(store.indexOf("check.ok !== true") > 0 && store.indexOf("check.ok !== true") < store.indexOf("await saveStripeSecretKey("));
  // The rights named for a restricted key cover every call the CRM makes with it.
  const rights = externalService("stripe")!.rights.join(" ");
  for (const [call, right] of [["checkout/sessions", "Checkout Sessions"], ["\"products\"", "Products"], ["\"prices\"", "Prices"], ["\"payment_links\"", "Payment Links"]]) {
    assert.ok(read("src/features/payments/stripe-checkout.ts").includes(call) && rights.includes(right), right);
  }
  const gateway = readdirSync("src/lib/operations-agent").filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  for (const name of gateway) assert.doesNotMatch(read(`src/lib/operations-agent/${name}`), /serviceKey\b|getServiceKey/, `${name} must not reach the keys`);
});

import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { historySameOrigin } from "./history-origin";

const publicUrl = "https://crm.example.org";
function request(origin?: string, host = "crm.example.org", site = "same-origin") {
  const headers = new Headers({ host, "sec-fetch-site": site, "x-forwarded-host": "other.example.org" });
  if (origin !== undefined) headers.set("origin", origin);
  return new NextRequest("http://localhost:3000/api/v1/history", { method: "POST", headers });
}

test("history imports use the configured HTTPS origin behind TLS termination", () => {
  assert.equal(historySameOrigin(request(publicUrl), publicUrl + "/"), true);
  assert.equal(historySameOrigin(request("http://localhost:3000", "localhost:3000"), ""), true);
  assert.equal(historySameOrigin(request(publicUrl), ""), false);
  assert.equal(historySameOrigin(request(publicUrl), "malformed"), false);
  assert.equal(historySameOrigin(request(publicUrl, "other.example.org"), publicUrl), false);
  assert.equal(historySameOrigin(request(publicUrl, "crm.example.org", "cross-site"), publicUrl), false);
  assert.equal(historySameOrigin(request("http://crm.example.org"), "http://crm.example.org"), false);
});

test("missing, opaque, foreign and noncanonical origins cannot import history", () => {
  for (const origin of [undefined, "null", "https://other.example.org", publicUrl + ".invalid", publicUrl + "/a", publicUrl + ":8443"]) {
    assert.equal(historySameOrigin(request(origin), publicUrl), false);
  }
});


test("only an explicitly configured exact loopback host can use local HTTP behind Next routing", () => {
  const local = "http://127.0.0.1:3000";
  assert.equal(historySameOrigin(request(local,"127.0.0.1:3000"), local),true);
  assert.equal(historySameOrigin(request(local,"other.example.org"), local),false);
  assert.equal(historySameOrigin(request("http://other.example.org","other.example.org"),"http://other.example.org"),false);
});

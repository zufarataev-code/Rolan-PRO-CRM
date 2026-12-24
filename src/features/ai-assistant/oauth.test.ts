import assert from "node:assert/strict";
import test from "node:test";

import { allowedRedirectUri, normalizeScopes, pkceChallengeS256, pkceMatches } from "./oauth";
import { MCP_TOOLS } from "@/lib/mcp/tools";

test("PKCE accepts only the matching verifier", () => {
  const verifier = "a".repeat(43);
  const challenge = pkceChallengeS256(verifier);
  assert.equal(pkceMatches(verifier, challenge), true);
  assert.equal(pkceMatches("b".repeat(43), challenge), false);
});

test("assistant scopes stay read-only unless the owner allows writes", () => {
  assert.deepEqual(normalizeScopes("crm.read crm.write", false), ["crm.read"]);
  assert.deepEqual(normalizeScopes(["crm.write"], true), ["crm.read", "crm.write"]);
});

test("redirect URIs are https, or local http for a CLI client", () => {
  assert.equal(allowedRedirectUri("https://chatgpt.com/connector/oauth/callback"), true);
  assert.equal(allowedRedirectUri("http://localhost:8787/callback"), true);
  assert.equal(allowedRedirectUri("http://example.com/callback"), false);
});

test("the assistant tool list cannot message clients, move money, or delete", () => {
  const names = MCP_TOOLS.map((tool) => tool.name).join(" ");
  assert.doesNotMatch(names, /send_|delete_|payment|payroll_pay|sms|email/);
  assert.ok(MCP_TOOLS.some((tool) => tool.name === "get_crm_project"));
  assert.ok(MCP_TOOLS.some((tool) => tool.name === "create_crm_client"));
});

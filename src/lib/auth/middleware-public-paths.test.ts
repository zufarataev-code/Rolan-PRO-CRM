import assert from "node:assert/strict";
import test from "node:test";

import { isPublicPath } from "../../../middleware";

test("allows the HMAC-protected website lead endpoint through session middleware", () => {
  assert.equal(isPublicPath("/api/v1/integrations/website/leads"), true);
});

test("does not make neighboring integration routes public", () => {
  assert.equal(isPublicPath("/api/v1/integrations/website/leads/status"), false);
  assert.equal(isPublicPath("/api/v1/integrations/google-ads/settings"), false);
});


test("allows only the HMAC-protected operations agent endpoint through session middleware", () => {
  assert.equal(isPublicPath("/api/v1/agent"), true);
  assert.equal(isPublicPath("/api/v1/agent/status"), false);
  assert.equal(isPublicPath("/api/v1/agents"), false);
});

test("the company data form is public and nothing beside that path is", () => {
  assert.equal(isPublicPath("/api/v1/public/company-intake/abc"), true);
  assert.equal(isPublicPath("/api/webhooks/twilio/inbound"), true);
  assert.equal(isPublicPath("/api/webhooks/twilio/status"), true);
  assert.equal(isPublicPath("/api/v1/public/company-intake"), false);
  assert.equal(isPublicPath("/api/v1/public/cabinet"), true);
  assert.equal(isPublicPath("/api/v1/public/cabinet/session"), true);
  assert.equal(isPublicPath("/api/v1/crm-ui/client-cabinet"), false);
  assert.equal(isPublicPath("/api/v1/crm-ui/projects"), false);
});

test("lets the watcher reach only the exact health endpoint without a session", () => {
  assert.equal(isPublicPath("/api/health"), true);
  assert.equal(isPublicPath("/api/health/details"), false);
  assert.equal(isPublicPath("/api/v1/health"), false);
});

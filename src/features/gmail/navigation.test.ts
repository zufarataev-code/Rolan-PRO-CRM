import assert from "node:assert/strict";
import test from "node:test";

import { ROLE_CODES } from "@/lib/auth/constants";
import { CRM_NAV } from "@/features/crm-shell/nav";
import { MAIL_HOME_HREF, getMailSettingsHref } from "./navigation";

test("mail returns the owner and managers to the new interface", () => {
  assert.equal(MAIL_HOME_HREF, "/crm");
});

test("mail settings open the CRM settings for the owner and the CRM for a manager", () => {
  assert.equal(getMailSettingsHref([ROLE_CODES.OWNER]), "/crm/section/settings");
  assert.equal(getMailSettingsHref([ROLE_CODES.MANAGER]), "/crm");
  assert.equal(getMailSettingsHref([ROLE_CODES.MANAGER, ROLE_CODES.OWNER]), "/crm/section/settings");
});

test("the new menu opens the mail for the owner and managers", () => {
  const mail = CRM_NAV.flatMap((group) => group.items).find((item) => item.href === "/crm/mail");
  assert.ok(mail, "«Почта» is in the menu");
  assert.equal(mail?.ownerOnly, undefined);
});

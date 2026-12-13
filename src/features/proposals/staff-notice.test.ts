import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { staffNoticeEmail, staffNoticeLink, staffNoticeRecipients } from "./staff-notice-core";

// Owner, 2026-12-12: «менеджер получает уведомление в бот Telegram, на почту и пуш, что клиент посмотрел / дал апрув».
test("the e-mail names the client and the proposal and links the project card; no money", () => {
  const mail = staffNoticeEmail({ title: "Клиент открыл КП", message: "Anna Lee · PRC-12 · Smart Film", legacyOrderId: "o1" }, "https://crm.example/");
  assert.equal(mail.subject, "Клиент открыл КП · Anna Lee · PRC-12 · Smart Film");
  assert.match(mail.body, /Открыть проект: https:\/\/crm\.example\/crm\/projects\/o1/);
  assert.doesNotMatch(mail.subject + mail.body, /\$/);
  assert.equal(staffNoticeLink("o1", ""), "", "no link when the site address is not configured");
  assert.equal(staffNoticeLink("../x", "https://crm.example"), "");
  assert.doesNotMatch(staffNoticeEmail({ title: "T", message: "M" }, "https://crm.example").body, /Открыть проект/);
});

test("each person is written to once; empty addresses and unlinked cards are skipped", () => {
  assert.deepEqual(
    staffNoticeRecipients([
      { email: "Danil@Example.com", legacy_user_ids: ["u_m1"] },
      { email: "danil@example.com ", legacy_user_ids: ["u_m1", "u_o1"] },
      { email: "not-an-address", legacy_user_ids: null },
      { email: null, legacy_user_ids: [] },
    ]),
    { emails: ["danil@example.com"], legacyIds: ["u_m1", "u_o1"] },
  );
});

test("the first view and the signature both go to Telegram and e-mail, outside the client's transaction", () => {
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  assert.match(service, /async function notifyProposalViewed[\s\S]{0,900}notifyStaffByTelegramAndEmail\(/);
  assert.match(service, /actionKey: "agreement\.signed",[\s\S]{0,400}\}\);\n\n  await notifyProposalSigned\(/);
  const notice = readFileSync("src/features/proposals/staff-notice.ts", "utf8");
  assert.match(notice, /sendTelegramToUsers\(legacyIds, telegramNotice\(notice\.title, notice\.message\)\)/);
  assert.match(notice, /sendPrimaryGmail\(\{ to, subject: mail\.subject, body: mail\.body/);
});

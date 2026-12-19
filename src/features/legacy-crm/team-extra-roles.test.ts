import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const line = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  if (start < 0) return "";
  const end = html.indexOf("\n", start);
  const first = html.slice(start, end);
  return first.trimEnd().endsWith("}") ? first : html.slice(start, html.indexOf("\n}", start) + 2);
};

// Owner, 2026-12-17: «должна быть возможность добавлять несколько ролей, например Зуфар — он и замерщик, и монтажник».
test("an owner who also installs appears among installers; the team page still lists him once", () => {
  const ctx: any = vm.createContext({
    db: { users: [
      { id: "z", role: "owner", extraRoles: ["installer", "measurer"] },
      { id: "i", role: "installer" },
      { id: "m", role: "manager", extraRoles: ["installer", "owner"] },
      { id: "x", role: "installer", active: false },
    ] },
  });
  vm.runInContext(["teamExtraRoleOptions", "userExtraRoles", "userHasRole", "usersByRole", "usersByMainRole", "activeUsers", "orderUserCanInstall", "orderUserCanMeasure"].map(line).join("\n"), ctx);
  const ids = (list: { id: string }[]) => JSON.stringify(list.map(u => u.id));
  assert.equal(ids(ctx.usersByRole("installer")), JSON.stringify(["z", "i", "m"]));
  assert.equal(ids(ctx.usersByRole("measurer")), JSON.stringify(["z"]));
  assert.equal(ids(ctx.usersByMainRole("installer")), JSON.stringify(["i"]));
  assert.equal(ids(ctx.activeUsers(["owner"])), JSON.stringify(["z"]), "an extra role can never be «owner»");
  const zufar = ctx.db.users[0];
  assert.equal(ctx.orderUserCanInstall({ installerIds: ["z"] }, zufar), true);
  assert.equal(ctx.orderUserCanMeasure({ measurerId: "z" }, zufar), true);
});

test("the team card lets the owner tick extra roles, also on his own card", () => {
  assert.match(html, /Также работает как/);
  assert.match(html, /class="tm-edit-extra-role"/);
  assert.match(html, /if \(extraRoles\.length\) u\.extraRoles = extraRoles; else delete u\.extraRoles;/);
});

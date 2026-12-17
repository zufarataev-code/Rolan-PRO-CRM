import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fn = (source: string, name: string) => source.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))?.[0] || "";

// Owner, 2026-12-17: «клиент апрувнул, а я не могу назначить монтаж… сними ограничения».
test("in «Режим наладки» the installation is booked without production or step checks", () => {
  const alerts: string[] = [];
  const ctx: any = vm.createContext({
    alert: (m: string) => alerts.push(m),
    projectProductionReadiness: () => ["подготовка производства не подтверждена"],
    orderWorkflowTransitionIssues: () => ["нет аванса"],
    orderUserCanManage: () => false, currentUser: () => ({ role: "owner" }), T: (k: string) => k,
    openProjectProductionWorkspace: () => {}, openRequiredOrderWorkflowStep: () => {},
    crmImportMode: () => true,
  });
  vm.runInContext(fn(html, "ensureProductionReadyForInstallation") + "\n" + fn(html, "ensureOrderWorkflowTransition"), ctx);
  assert.equal(ctx.ensureProductionReadyForInstallation({}), true);
  assert.equal(ctx.ensureOrderWorkflowTransition({}, "installation_scheduled"), true);
  assert.deepEqual(alerts, []);
  ctx.crmImportMode = () => false;
  assert.equal(ctx.ensureProductionReadyForInstallation({}), false, "outside the mode the check stays");
  assert.equal(ctx.ensureOrderWorkflowTransition({}, "installation_scheduled"), false);
});

test("«Назначить монтаж» in «Режим наладки» accepts the project without a KP or payment", () => {
  assert.match(stages, /else if \(typeof crmImportMode === 'function' && crmImportMode\(\)\) changeStatus\(oid, 'proposal_accepted'/);
});

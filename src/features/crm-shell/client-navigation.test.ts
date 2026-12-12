import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { test } from "node:test";
import { crmClientFrame, crmProjectFrame } from "./nav";
import { workingSectionRendered } from "./working-frame-ready";

const observed = { hash: "", themed: true, view: "", orderId: "", newProject: false, agentOpen: false };

test("client and project routes use one encoded CRM record ID", () => {
  assert.deepEqual(crmClientFrame("/crm/clients/qa%20client"), { title: "Клиент", src: "/legacy-crm#/contact/qa%20client" });
  assert.deepEqual(crmProjectFrame("/crm/projects/qa%20project"), { title: "Проекты", src: "/legacy-crm#/order/qa%20project" });
  assert.equal(crmClientFrame("/crm/clients"), null);
  assert.equal(crmClientFrame("/crm/clients/a%2Fb"), null);
  assert.equal(crmProjectFrame("/crm/projects/%E0%A4"), null);
});

test("the frame waits for the exact decoded working record, not the previous screen", () => {
  const contact = { ...observed, hash: "#/contact/qa%20client", view: "clientProfile", contactId: "qa client", contactPainted: true };
  assert.equal(workingSectionRendered(contact.hash, contact), true);
  assert.equal(workingSectionRendered(contact.hash, { ...contact, contactId: "another" }), false);
  assert.equal(workingSectionRendered(contact.hash, { ...contact, contactPainted: false }), false);
  const project = { ...observed, hash: "#/order/qa%20project", view: "orderDetails", orderId: "qa project" };
  assert.equal(workingSectionRendered(project.hash, project), true);
  assert.equal(workingSectionRendered(project.hash, { ...project, orderId: "other" }), false);
});

test("the contact route opens only a visible client; moving to a project clears the editor", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const router = html.slice(html.indexOf("function decodeLegacyWorkingRecordId("), html.indexOf("window.addEventListener('hashchange'"));
  const state: { [key: string]: unknown } = { modal: null };
  const location = { hash: "#/contact/qa%20client" };
  const opened: string[] = [];
  const parse = runInNewContext(router + "\nparseHash", {
    location, state, currentUser: () => ({ role: "manager" }),
    visibleClientsForUser: () => [{ id: "qa client" }],
    openClientContactProfile: (id: string) => { opened.push(id); state.modal = "client editor"; },
  }) as () => void;
  parse();
  assert.deepEqual(opened, ["qa client"]);
  assert.equal(state.modal, "client editor");
  state.modal = "unsaved contact edits";
  parse();
  assert.equal(state.modal, "unsaved contact edits");
  assert.deepEqual(opened, ["qa client"]);
  location.hash = "#/contact/not-listed";
  parse();
  assert.deepEqual(opened, ["qa client"]);
  assert.equal(state.modal, null);
  location.hash = "#/order/qa%20project";
  parse();
  assert.equal(state.openClientProfileId, null);
  assert.equal(state.openOrderId, "qa project");
  assert.equal(state.view, "orderDetails");
});

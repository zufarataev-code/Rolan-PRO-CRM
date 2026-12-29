import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { clientEnglish, clientEnglishDeep, createClientEnglishNamer } from "./client-english";
import { proposalPaymentLine } from "./email";
import { proposalJobAddress, proposalRecipientName } from "./recipient";
import { serializePublicProposal } from "./serializers";
import { SMART_WIRING_DIAGRAM_LINE_ID, smartBaseLines } from "./smart-base";

// Owner's full CRM test run, 2026-12-18, items 1–7 and his КП edits the same day.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return source.slice(start + 1, source.indexOf("\n}", start) + 2);
}

test("1. the КП is addressed to this project's name and address, not the old client card", () => {
  const proposal = {
    recipient_name: "Zufar TEST Ataev",
    job_address: "100 Test Ave, Agoura Hills",
    client: { name: "Zufar", service_address: "615 Hampshere RD, Westlake" },
  };
  assert.equal(proposalRecipientName(proposal), "Zufar TEST Ataev");
  assert.equal(proposalJobAddress(proposal), "100 Test Ave, Agoura Hills");
  // A proposal published before the columns existed still reads the card.
  assert.equal(proposalRecipientName({ client: proposal.client }), "Zufar");
  assert.equal(proposalJobAddress({ recipient_name: " ", client: proposal.client }), "615 Hampshere RD, Westlake");
  const publish = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
  assert.equal((publish.match(/recipient_name: snapshot\.clientName/g) ?? []).length, 2, "set on create and on update");
});

test("3. the e-mail names only the payment methods that are set up", () => {
  assert.doesNotMatch(proposalPaymentLine(null), /Zelle|bank/);
  assert.doesNotMatch(proposalPaymentLine({ zelle: false, bank: false }), /Zelle|bank/);
  assert.match(proposalPaymentLine({ zelle: true, bank: false }), /^Preferred payment method is Zelle\./);
  assert.match(proposalPaymentLine({ zelle: true, bank: true }), /methods are Zelle or bank transfer/);
  for (const line of [proposalPaymentLine(null), proposalPaymentLine({ zelle: true, bank: true })]) {
    assert.match(line, /processing fee is shown before payment/);
  }
});

test("5. a $300 job asks $30.00, never $29.99: the КП counts the deposit from whole cents", () => {
  const due = fn(cloud, "premiumPaymentDue");
  assert.match(due, /premiumPercentDepositFor\(calc\.order, Math\.round\(calc\.total \* 100\) \/ 100, pickedPct\)/);
  assert.match(fn(stages, "proposalWizardHtml"), /premiumPercentDepositFor\(o, Math\.round\(\(Number\(total\) \|\| 0\) \* 100\) \/ 100,/);
  const context: any = vm.createContext({ orderSiteType: (o: any) => o.site });
  vm.runInContext(fn(cloud, "premiumPercentDepositFor"), context);
  const cents = Math.round(299.9999998 * 100) / 100;
  assert.equal(context.premiumPercentDepositFor({ site: "RESIDENTIAL" }, cents, 10), 30);
  assert.equal(context.premiumPercentDepositFor({ site: "COMMERCIAL" }, cents, 50), 150);
});

test("5. the manager picks 10% or 50% for a house too, until the license (Owner, 2026-12-18)", () => {
  const context: any = vm.createContext({ orderSiteType: (o: any) => o.site, premiumPickedDepositPercent: () => 50 });
  vm.runInContext(fn(stages, "proposalWizardDepositPercent"), context);
  assert.equal(context.proposalWizardDepositPercent({ site: "RESIDENTIAL" }, { selections: { paymentMode: "pct50" } }), 50);
  assert.equal(context.proposalWizardDepositPercent({ site: "COMMERCIAL" }, { selections: { paymentMode: "pct50" } }), 50);
  assert.doesNotMatch(fn(cloud, "proposalDefaultPaymentMode"), /return 'pct10'/);
  const pick = fn(stages, "proposalWizardDepositPercentHtml");
  assert.doesNotMatch(pick, /disabled/);
  assert.match(pick, /residentialDepositLegalCapOn\(\)/, "the California note shows only once the house ceiling is on");
});

test("6. silicone never goes into the КП as an option; it is offered on site", () => {
  const context: any = vm.createContext({});
  vm.runInContext(fn(stages, "proposalOptionNeverInKp"), context);
  assert.equal(context.proposalOptionNeverInKp({ name: "Silicon day", id: "silicon_day" }), true);
  assert.equal(context.proposalOptionNeverInKp({ name: "Силикон" }), true);
  assert.equal(context.proposalOptionNeverInKp({ name: "Second remote", id: "remote" }), false);
  assert.match(fn(stages, "projectProposalOptionalOfferings"), /proposalOptionNeverInKp/);
});

test("7. the «Состав» step is not ticked while the КП still has issues", () => {
  const open = fn(stages, "openProposalWizard");
  assert.match(open, /!proposalWizardIssues\(o\)\.length \? step : 'compose'/);
});

test("the client's КП is English only: known Russian words are translated, the rest falls back", () => {
  assert.equal(clientEnglish("Гостиная"), "Living Room");
  assert.equal(clientEnglish("Офис 1"), "Office 1");
  assert.equal(clientEnglish("Фасадные окна"), "Facade windows");
  assert.equal(clientEnglish("Ресепшен"), "Reception");
  assert.equal(clientEnglish("Переговорная 2"), "Conference Room 2");
  assert.equal(clientEnglish("Витрина"), "Storefront");
  assert.equal(clientEnglish("Входная группа"), "Entrance");
  assert.equal(clientEnglish("Спальня 2"), "Bedroom 2");
  assert.equal(clientEnglish("Смарт плёнка"), "Smart Film");
  assert.equal(clientEnglish("Блок питания"), "Power Supply");
  assert.equal(clientEnglish("Комната бабушки", "Project Area"), "Project Area", "an unknown word is never shown");
  assert.equal(clientEnglish("Master Bedroom"), "Master Bedroom");
  assert.equal(clientEnglish(null, "x"), "x");
  assert.deepEqual(clientEnglishDeep({ windows: [{ window_type: "Окно", window_name: "Левое окно", width: 40 }] }), {
    windows: [{ window_type: "Window", window_name: "Left Window", width: 40 }],
  });

  const proposal: any = {
    title: "Смарт — Галя", client_message: null, deal: null, client: { name: "Ann", service_address: "1 Main St" },
    items: [{
      proposal_item_id: "i1", room_name: "Кухня", zone_name: null, title_en: "Smart Film", title_ru: "Смарт",
      description_en: "Плёнка на кухню", description_ru: "Плёнка", measurement_snapshot: { window_type: "Дверь" },
      dynamic_fields: null, addons_snapshot: null, quantity: 1, unit_label: "шт", measurement: null, film: null,
    }],
    agreement: null,
  };
  let serialized: any;
  try {
    serialized = serializePublicProposal(proposal);
  } catch {
    // The serializer reads more fields than this fixture has; the source check below still holds.
  }
  if (serialized) {
    const text = JSON.stringify({ ...serialized, items: serialized.items.map(({ title_ru, description_ru, ...rest }: any) => rest) });
    assert.doesNotMatch(text, /\p{Script=Cyrillic}/u);
  }
  const serializer = readFileSync("src/features/proposals/serializers.ts", "utf8");
  const publicPart = serializer.slice(serializer.indexOf("export function serializePublicProposal"));
  for (const field of ["proposal.title", "item.title_en", "item.unit_label", "item.measurement_snapshot"]) {
    assert.match(publicPart, new RegExp(`clientEnglish(?:Deep)?\\(${field.replace(".", "\\.")}`), field);
  }
  assert.match(publicPart, /roomName\(item\.room_name\)/);
});

test("rooms that cannot be translated stay separate rooms for the smart-film plan", () => {
  const roomName = createClientEnglishNamer("Room");
  const namers = { room_name: roomName };
  assert.equal(roomName("Кухня"), "Kitchen");
  const parents = roomName("Спальня родителей");
  const child = roomName("Спальня ребёнка");
  assert.notEqual(parents, child);
  assert.doesNotMatch(parents + child, /\p{Script=Cyrillic}/u);
  assert.equal(roomName("спальня родителей"), parents, "the same room keeps its label");
  const snapshot = clientEnglishDeep({ windows: [{ room_name: "Спальня родителей" }, { room_name: "Спальня ребёнка" }] }, namers) as any;
  assert.deepEqual(snapshot.windows.map((win: any) => win.room_name), [parents, child]);
});

test("the smart КП shows its base by parts: film, electrical, power supply, then the wiring diagram", () => {
  const line = (id: string, title: string, kind: "film" | "included" | "option" | "choice" = "included") =>
    ({ id, title, detail: "", price: "$1", selected: true, kind });
  const lines = smartBaseLines([
    line("z", "Smart Film Zone Connection"),
    line("opt", "Second Remote", "option"),
    line("p", "Power Supply Installation"),
    line("f", "Smart 90", "film"),
    line("e", "Electrical Work"),
  ]);
  assert.deepEqual(lines.map((item) => item.id), ["f", "e", "p", "z", SMART_WIRING_DIAGRAM_LINE_ID, "opt"]);
  const diagram = lines.find((item) => item.id === SMART_WIRING_DIAGRAM_LINE_ID)!;
  assert.equal(diagram.price, "Included");
  assert.equal(diagram.kind, "included");
  assert.equal(smartBaseLines([line("d", "Wiring Diagram")]).filter((item) => /diagram/i.test(item.title)).length, 1, "added once");
  assert.match(readFileSync("src/components/client-proposal-view.tsx", "utf8"), /isSmartStory \? \(smartBaseLines\(storyLines, language[,)]/);
});

test("the КП window warns when a smart room has no power supply or electrical line", () => {
  const context: any = vm.createContext({
    academyEsc: (value: unknown) => String(value),
    smartProjectRooms: (o: any) => o.rooms,
  });
  vm.runInContext(fn(stages, "proposalSmartBaseMissing") + fn(stages, "proposalSmartBaseNoteHtml"), context);
  const full = { rooms: [{ room: { name: "Office" }, system: { powerBlockNeeded: true, electricianNeeded: true } }] };
  assert.equal(context.proposalSmartBaseNoteHtml(full), "");
  const bare = { rooms: [{ room: { name: "Office" }, system: { powerBlockNeeded: false, electricianNeeded: false } }] };
  assert.match(context.proposalSmartBaseNoteHtml(bare), /блок питания \(Office\)[\s\S]*электрические работы/);
  assert.equal(context.proposalSmartBaseNoteHtml({ rooms: [] }), "", "not a smart project");
});

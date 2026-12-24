import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { injectOrderIntakeCleanup } from "./order-intake-cleanup";

// Just enough of a page: elements with text, and a count of how often each one's text is read.
class Element {
  reads = 0;
  constructor(public tagName: string, private own = "", public children: Element[] = []) {}
  get textContent(): string {
    this.reads += 1;
    return this.text();
  }
  text(): string {
    return this.own + this.children.map((child) => child.text()).join(" ");
  }
  querySelectorAll(): Element[] {
    return this.children.flatMap((child) => [child, ...child.querySelectorAll()]);
  }
}

function finder(body: Element) {
  const page = injectOrderIntakeCleanup("<html><head></head><body></body></html>");
  const start = page.indexOf("const normalize =");
  const code = page.slice(start, page.indexOf("const lowestCommonAncestor", start));
  return vm.runInNewContext(`(() => { ${code} return findSmallestContaining; })()`, { document: { body }, HTMLElement: Element }) as (root: Element, needles: string[]) => Element | null;
}

test("the CRM's own code inside the page is never read when looking for the new project window", () => {
  const code = new Element("SCRIPT", "function x() { return 'Новый проект Выберите контакт'; }");
  const nested = new Element("STYLE", "Новый проект Выберите контакт");
  const app = new Element("DIV", "Проекты", [new Element("B", "Новый проект"), nested]);
  const body = new Element("BODY", "", [app, code]);
  assert.equal(finder(body)(body, ["Новый проект", "Клиент и объект"]), null);
  assert.equal(code.reads, 0);
  assert.equal(body.reads, 0);
});

test("the window itself is still found: the smallest element with all the words", () => {
  const inner = new Element("SECTION", "Новый проект", [new Element("P", "Выберите контакт")]);
  const app = new Element("DIV", "Проекты", [new Element("DIV", "меню", [inner])]);
  const body = new Element("BODY", "", [new Element("SCRIPT", "Новый проект Выберите контакт"), app]);
  const find = finder(body);
  assert.equal(find(body, ["Новый проект", "Выберите контакт"]), inner);
  assert.equal(find(inner, ["Новый проект", "Выберите контакт"]), inner);
});

test("the card's «Параметры» button waits for the data instead of failing on a saved copy of the card", () => {
  const page = injectOrderIntakeCleanup("<html><head></head><body></body></html>");
  const start = page.indexOf("const enhanceOrderParametersAction =");
  const code = page.slice(start, page.indexOf("let queued = false", start));
  const sub = { textContent: "" };
  const attributes: Record<string, string> = {};
  const button = {
    onclick: null as unknown,
    querySelector: (selector: string) => (selector === ".order-action-title" ? { textContent: "Параметры" } : sub),
    getAttribute: (name: string) => attributes[name] ?? null,
    setAttribute: (name: string, value: string) => { attributes[name] = value; },
    removeAttribute: () => {},
  };
  const context = vm.createContext({
    window: {},
    document: { querySelectorAll: () => [button] },
    state: { openOrderId: "o5" },
    normalize: (value: string) => value,
    catalogList: () => [],
    selectedMaterialFromOrder: () => "",
    complexityKeys: ["standard"],
    complexityCoef: () => 1,
    materialLabel: () => "",
  });
  // The same declarations as in the CRM itself: the data is null until the server has answered.
  vm.runInContext(`let db = null; function getOrder(id) { return db.orders.find(o => o.id === id); }
    var load = (value) => { db = value; }; var enhance = (() => { ${code}; return enhanceOrderParametersAction; })();`, context);

  assert.doesNotThrow(() => vm.runInContext("enhance()", context));
  assert.equal(button.onclick, null);
  vm.runInContext("load({ orders: [{ id: 'o5' }] }); enhance()", context);
  assert.equal(attributes["data-rolanpro-order-parameters"], "o5");
  assert.equal(typeof button.onclick, "function");
  assert.equal(sub.textContent, "плёнка не выбрана · ×1.00");
});

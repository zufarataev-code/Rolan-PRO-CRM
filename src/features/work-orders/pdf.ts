import { readFile } from "node:fs/promises";
import path from "node:path";

import { COMPANY_PHONE_DISPLAY } from "@/features/sales/lead-first-touch-core";

import { visitWhen, type SheetService, type WorkOrderSheet } from "./model";
import { hex, PdfDocument, readFont, textWidth, wrapText, type PdfFont } from "./pdf-writer";

/** The performer's sheet as a PDF for a phone or paper: where, when, what, and the sizes. No prices, no pay. */

const EMERALD = hex("#002e32");
const MID = hex("#004d4f");
const MINT = hex("#d2e3da");
const PAPER = hex("#eaf2ee");
const INK = hex("#3c3c3b");
const ALERT = hex("#8f2027");
const WIDTH = 612, HEIGHT = 792, MARGIN = 40, BOTTOM = HEIGHT - 52;
const INNER = WIDTH - MARGIN * 2;

let assets: Promise<{ regular: PdfFont; bold: PdfFont; logo: string }> | null = null;
function loadAssets() {
  assets ??= (async () => {
    const file = (...parts: string[]) => path.join(process.cwd(), "public", ...parts);
    const [regular, bold, logo] = await Promise.all([
      readFile(file("fonts", "brand", "WixMadeforDisplay-Regular.ttf")), readFile(file("fonts", "brand", "WixMadeforDisplay-Bold.ttf")), readFile(file("brand", "rolan-pro-logo-dark.svg"), "utf8"),
    ]);
    return { regular: readFont("Regular", regular), bold: readFont("Bold", bold), logo };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

export const mapUrl = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export function workOrderFileName(sheet: WorkOrderSheet) {
  return `Заказ-наряд ${sheet.number} ${sheet.performer.name}.pdf`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").slice(0, 120);
}

export async function renderWorkOrderPdf(sheet: WorkOrderSheet): Promise<Buffer> {
  const { regular, bold, logo } = await loadAssets();
  const doc = new PdfDocument(WIDTH, HEIGHT, `Заказ-наряд ${sheet.number}`);
  let y = 0;

  const newPage = () => {
    doc.addPage();
    doc.rect(0, 0, WIDTH, HEIGHT, hex("#ffffff"));
    if (doc.pageCount === 1) {
      doc.logo(logo, MARGIN, 30, 44);
      doc.text(bold, "Заказ-наряд", WIDTH - MARGIN - textWidth(bold, "Заказ-наряд", 20), 48, 20, EMERALD);
      doc.text(regular, sheet.number, WIDTH - MARGIN - textWidth(regular, sheet.number, 12), 66, 12, INK);
      y = 96;
    } else {
      doc.text(bold, `Заказ-наряд ${sheet.number}`, MARGIN, 40, 11, EMERALD);
      doc.text(regular, sheet.performer.name, WIDTH - MARGIN - textWidth(regular, sheet.performer.name, 11), 40, 11, INK);
      doc.rect(MARGIN, 48, INNER, 0.8, MINT);
      y = 64;
    }
  };
  const room = (height: number) => { if (y + height > BOTTOM) { newPage(); return true; } return false; };
  const paragraph = (font: PdfFont, value: string, size: number, x: number, width: number, color = INK) => {
    for (const line of wrapText(font, value, size, width)) {
      room(size * 1.4);
      doc.text(font, line, x, y + size, size, color);
      y += size * 1.4;
    }
  };

  newPage();

  // Where and when: what a person looks for first, in large type.
  const facts: { label: string; value: string; url?: string; strong?: boolean }[] = [
    { label: "Кому", value: sheet.performer.name, strong: true },
    { label: "Где", value: sheet.address || "Адрес не указан, уточните в офисе", url: sheet.address ? mapUrl(sheet.address) : undefined, strong: true },
    ...(sheet.client ? [{ label: "Клиент", value: [sheet.client.name, sheet.client.phone].filter(Boolean).join(", ") }] : []),
    { label: "На объекте", value: sheet.siteContact },
    { label: "Доступ", value: sheet.access },
    { label: "Особенности", value: sheet.notes },
  ].filter((fact) => fact.value);
  for (const fact of facts) {
    const font = fact.strong ? bold : regular;
    const size = fact.strong ? 13 : 11;
    const lines = wrapText(font, fact.value, size, INNER - 92);
    room(size * 1.4);
    doc.text(regular, fact.label, MARGIN, y + size, 11, MID);
    for (const line of lines) {
      room(size * 1.4);
      doc.text(font, line, MARGIN + 92, y + size, size, fact.strong ? EMERALD : INK);
      if (fact.url) {
        const width = textWidth(font, line, size);
        doc.rect(MARGIN + 92, y + size + 2.4, width, 0.7, MID);
        doc.link(MARGIN + 92, y, width, size * 1.4, fact.url);
      }
      y += size * 1.4;
    }
    y += 5;
  }
  y += 8;

  for (const service of sheet.services) drawService(service);

  const pages = doc.pageCount;
  for (let index = 0; index < pages; index++) {
    doc.onPage(index, () => {
      const call = `Вопросы по работе: ${COMPANY_PHONE_DISPLAY}`;
      doc.rect(MARGIN, HEIGHT - 40, INNER, 0.8, MINT);
      doc.text(regular, call, MARGIN, HEIGHT - 24, 10, INK);
      doc.link(MARGIN, HEIGHT - 36, textWidth(regular, call, 10), 16, `tel:+1${COMPANY_PHONE_DISPLAY.replace(/\D/g, "")}`);
      const count = `Страница ${index + 1} из ${pages}`;
      doc.text(regular, count, WIDTH - MARGIN - textWidth(regular, count, 10), HEIGHT - 24, 10, INK);
    });
  }
  return doc.toBuffer();

  function drawService(service: SheetService) {
    const visits = service.visits.map((visit) => ({ ...visit, when: visitWhen(visit.at, visit.endsAt) }));
    const titleLines = wrapText(bold, service.name, 14, INNER - 24);
    const several = visits.length > 1;
    const head = 14 + titleLines.length * 19 + visits.reduce((sum, visit) => sum + 18 + (visit.crew.length ? 15 : 0), 0) + (service.film ? 16 : 0) + (service.quantity || service.pieces ? 16 : 0) + 6;
    room(head + (service.rooms.length ? 70 : 0));
    doc.rect(MARGIN, y, INNER, head, PAPER);
    doc.rect(MARGIN, y, 4, head, MID);
    let line = y + 10;
    const put = (font: PdfFont, value: string, size: number, step: number, color = INK) => {
      const [first = "", ...rest] = wrapText(font, value, size, INNER - 28);
      doc.text(font, rest.length ? `${first}…` : first, MARGIN + 16, line + size, size, color);
      line += step;
    };
    for (const part of titleLines) put(bold, part, 14, 19, EMERALD);
    for (const visit of visits) {
      put(bold, several || visit.title ? `${visit.title || service.name}: ${visit.when}` : visit.when, 12, 18, visit.at ? MID : ALERT);
      if (visit.crew.length) put(regular, `На объекте: ${visit.crew.join(", ")}`, 10.5, 15);
    }
    if (service.film) put(regular, `Плёнка: ${service.film}`, 11.5, 16);
    if (service.pieces) put(regular, `Окон: ${service.pieces}, площадь ${service.areaSqft.toFixed(2)} sq ft`, 11.5, 16);
    else if (service.quantity) put(regular, `Количество: ${service.quantity}`, 11.5, 16);
    y += head + 10;
    if (service.rooms.length) drawSizes(service);
    y += 10;
  }

  function drawSizes(service: SheetService) {
    const smart = service.rooms.some((item) => item.windows.some((win) => win.side));
    const unit = sheet.unit === "мм" ? "мм" : "дюймы";
    // Name | width | height | pieces | sq ft | connection side
    const columns = smart ? [0, 176, 262, 348, 392, 446] : [0, 226, 326, 426, 478, INNER];
    const header = () => {
      const titles = ["Окно", `Ширина, ${unit}`, `Высота, ${unit}`, "Шт.", "sq ft", smart ? "Подключение" : ""];
      titles.forEach((title, index) => title && doc.text(regular, title, MARGIN + columns[index], y + 9, 9, MID));
      y += 14;
      doc.rect(MARGIN, y, INNER, 0.8, MINT);
      y += 4;
    };
    const roomTitle = (name: string) => { doc.text(bold, name, MARGIN, y + 12, 12, EMERALD); y += 19; };
    for (const item of service.rooms) {
      room(64);
      roomTitle(item.name);
      header();
      for (const win of item.windows) {
        const names = wrapText(bold, win.name, 11, columns[1] - 10);
        const under = [service.film ? "" : win.film, ...win.notes].filter(Boolean).flatMap((note) => wrapText(regular, note, 9.5, INNER - 8));
        const height = names.length * 15 + under.length * 13 + 7;
        if (room(height)) { roomTitle(`${item.name}, продолжение`); header(); }
        names.forEach((name, index) => doc.text(bold, name, MARGIN, y + 12 + index * 15, 11, INK));
        [win.width || "—", win.height || "—", String(win.qty), win.areaSqft ? win.areaSqft.toFixed(2) : "—"].forEach((value, index) =>
          doc.text(index < 2 ? bold : regular, value, MARGIN + columns[index + 1], y + 12, index < 2 ? 13 : 11, index < 2 ? EMERALD : INK));
        if (win.side) doc.text(regular, win.side, MARGIN + columns[5], y + 12, 11, win.side === "уточнить" ? ALERT : INK);
        y += names.length * 15;
        for (const note of under) { doc.text(regular, note, MARGIN, y + 10, 9.5, note.startsWith("размер не снят") || note.startsWith("плёнка не") ? ALERT : INK); y += 13; }
        y += 3;
        doc.rect(MARGIN, y, INNER, 0.5, MINT);
        y += 4;
      }
      y += 6;
    }
  }
}

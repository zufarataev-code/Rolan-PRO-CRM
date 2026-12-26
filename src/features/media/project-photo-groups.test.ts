import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20 (voice): «добавил фото… до и после ставлю, но я не вижу в проекте эти файлы».
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function slice(from: string, to: string) {
  const start = legacy.indexOf(from);
  const end = legacy.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return legacy.slice(start, end);
}

function galleryContext() {
  const context: Record<string, unknown> = {};
  vm.createContext(context);
  vm.runInContext(
    [
      slice("function academyEsc(", "\n}\n") + "\n}\n",
      slice("function jsQuote(", "\n}\n") + "\n}\n",
      slice("const PROJECT_PHOTO_GROUPS = [", "function setOrderPhotoCategory("),
      "this.renderProjectPhotoGallery = renderProjectPhotoGallery; this.projectPhotoCategoryLabel = projectPhotoCategoryLabel;",
    ].join("\n"),
    context,
  );
  return context as {
    renderProjectPhotoGallery: (o: unknown, opts?: unknown) => string;
    projectPhotoCategoryLabel: (c: string) => string;
  };
}

const project = {
  id: "omx1",
  photos: [
    { id: "p1", category: "before", dataUrl: "/api/v1/legacy-crm/thumb/aaa", url: "/v/1" },
    { id: "p2", category: "after", dataUrl: "data:image/jpeg;base64,AAAA", url: "/v/2" },
    { id: "p3", category: "measurement", dataUrl: "/api/v1/legacy-crm/thumb/ccc", url: "/v/3" },
    { id: "p4", category: "after", kind: "video", dataUrl: "/v/4", url: "/v/4" },
  ],
};

test("the project card shows every photo, grouped as До / После / С замера", () => {
  const { renderProjectPhotoGallery } = galleryContext();
  const html = renderProjectPhotoGallery(project, { canAdd: true });
  assert.match(html, /data-project-photos/);
  for (const id of ["p1", "p2", "p3", "p4"]) assert.match(html, new RegExp(`openPhotoLightbox\\('omx1','${id}'\\)`));
  const before = html.slice(html.indexOf('data-photo-group="before"'), html.indexOf('data-photo-group="after"'));
  assert.match(before, /До монтажа/);
  assert.match(before, /src="\/api\/v1\/legacy-crm\/thumb\/aaa"/);
  const after = html.slice(html.indexOf('data-photo-group="after"'), html.indexOf('data-photo-group="measurement"'));
  assert.match(after, /После монтажа <span[^>]*>2</);
  // A video with no drawn frame is not put in an <img>.
  assert.doesNotMatch(after, /src="\/v\/4"/);
});

test("each group has its own add button, so the photo goes in with the group the person chose", () => {
  const { renderProjectPhotoGallery } = galleryContext();
  const html = renderProjectPhotoGallery(project, { canAdd: true });
  for (const category of ["before", "after", "measurement"]) {
    assert.match(html, new RegExp(`addOrderPhotoAs\\('omx1','${category}'\\)`));
  }
  const installer = renderProjectPhotoGallery(project, { canAdd: true, addCategories: ["before", "after"] });
  assert.doesNotMatch(installer, /addOrderPhotoAs\('omx1','measurement'\)/);
  const readOnly = renderProjectPhotoGallery(project, { canAdd: false });
  assert.doesNotMatch(readOnly, /addOrderPhotoAs/);
});

test("photos with an unknown group are still shown, under «Другие»", () => {
  const { renderProjectPhotoGallery, projectPhotoCategoryLabel } = galleryContext();
  const html = renderProjectPhotoGallery({ id: "o2", photos: [{ id: "x", dataUrl: "/api/v1/legacy-crm/thumb/x" }] });
  assert.match(html, /data-photo-group="other"/);
  assert.equal(projectPhotoCategoryLabel("before"), "До монтажа");
  assert.equal(projectPhotoCategoryLabel(undefined as unknown as string), "Другие");
});

test("the project card and the installer's ТЗ-лист render the gallery, and the old add button without a choice is gone", () => {
  assert.doesNotMatch(legacy, /sub: 'до \/ после \/ замер', onclick: `addOrderPhoto\(/);
  assert.doesNotMatch(legacy, /sub: 'до или после монтажа', onclick: `addOrderPhoto\(/);
  const clean = slice("function renderOrderCleanDetails(", "function renderInstallerTechnicalWorkspace(");
  assert.match(clean, /renderProjectPhotoGallery\(o, \{ canAdd:/);
  const installer = slice("function renderInstallerTechnicalWorkspace(", "function renderOrderDetails(");
  assert.match(installer, /renderProjectPhotoGallery\(o, \{ canAdd: true, addCategories: \['before', 'after'\] \}\)/);
});

test("after an upload the open «Файлы и история» window is opened again, and a photo's group can be changed", () => {
  const add = slice("function addOrderPhoto(", "function setPhotoCategory(");
  assert.match(add, /const reopenPhotos = !!document\.querySelector\('\.order-workspace-modal \[data-project-photos\]'\);/);
  assert.equal((add.match(/projectPhotosReopen\(reopenPhotos\)/g) || []).length, 2);
  const lightbox = slice("function openPhotoLightbox(", "// ---------- CSV IMPORT");
  assert.match(lightbox, /setOrderPhotoCategory\(/);
  assert.doesNotMatch(lightbox, /p\.category\.charAt/);
});

test("the photo window is opened again only after the card is redrawn with the new photo", () => {
  const frames: Array<() => void> = [];
  const events: string[] = [];
  const context: Record<string, unknown> = {
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
    renderNow: () => events.push("redraw"),
    projectCardOpenWorkspace: (key: string) => events.push(`open:${key}`),
  };
  vm.createContext(context);
  vm.runInContext(
    [
      "let __renderScheduled = false;",
      slice("function render() {", "\n}\n") + "\n}\n",
      slice("function projectPhotosReopen(", "function renderProjectPhotoGallery("),
      "render(); projectPhotosReopen(true); projectPhotosReopen(false);",
    ].join("\n"),
    context,
  );
  assert.deepEqual(events, []);
  while (frames.length) frames.shift()!();
  assert.deepEqual(events, ["redraw", "open:history"]);
});

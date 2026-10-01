"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function loadModule(relativePath, context) {
  const source = fs.readFileSync(path.join(ROOT, relativePath), "utf8");
  vm.runInNewContext(source, context, { filename: relativePath });
}

function baseContext(zotAssets, extra) {
  return Object.assign(
    {
      Zotero: { ZotAssets: zotAssets },
      console,
    },
    extra || {}
  );
}

test("generated PDF names stay within the filesystem byte budget", () => {
  const za = {
    Log: { warn() {} },
    Prefs: {
      DEFAULTS: {
        filenameTemplate: "{firstAuthorLastName}_{year}_{parentTitle}_{role}.pdf",
      },
    },
    Strings: { get() { return "fallback"; } },
    Compat: {},
  };
  const context = baseContext(za);
  loadModule("addon/content/modules/filename.js", context);

  const name = za.Filename.render(
    "{firstAuthorLastName}_{year}_{parentTitle}_{role}.pdf",
    {
      firstAuthorLastName: "张",
      year: "2026",
      parentTitle: "超长中文标题".repeat(80),
      role: "Main",
    }
  );

  assert.ok(Buffer.byteLength(name, "utf8") <= 240);
  assert.match(name, /\.pdf$/);
  assert.equal(name.includes("\ufffd"), false);
});

test("collision suffixes also stay within the filename byte budget", async () => {
  const za = {
    Log: { warn() {} },
    Prefs: { DEFAULTS: { filenameTemplate: "{parentTitle}.pdf" } },
    Strings: { get() { return "fallback"; } },
    Compat: {
      joinPath(dir, leaf) {
        return dir + "/" + leaf;
      },
      pathsEqual() {
        return false;
      },
      async fileExists(candidate) {
        return !candidate.endsWith("__2.pdf");
      },
    },
  };
  loadModule("addon/content/modules/filename.js", baseContext(za));

  const desired = "文".repeat(200) + ".pdf";
  const result = await za.Filename.ensureUnique("/library", desired, null);

  assert.ok(Buffer.byteLength(result, "utf8") <= 240);
  assert.match(result, /__2\.pdf$/);
});

test("Windows paths compare case-insensitively", () => {
  const za = { Log: { info() {}, warn() {}, error() {} } };
  const context = baseContext(za, {
    Services: { appinfo: { OS: "WINNT" } },
    PathUtils: {
      parent() { return ""; },
      filename() { return ""; },
      join(...parts) { return parts.join("\\"); },
    },
  });
  loadModule("addon/content/modules/compat.js", context);

  assert.equal(
    za.Compat.pathsEqual("C:\\Papers\\Smith.PDF", "c:/papers/smith.pdf"),
    true
  );
});

test("role storage recovers from a JSON array preference", () => {
  let stored = "[]";
  const za = {
    Log: { error() {}, warn() {} },
    Prefs: {
      getString() { return stored; },
      set(key, value) {
        stored = value;
        return true;
      },
    },
  };
  loadModule("addon/content/modules/roleStore.js", baseContext(za));

  const item = { libraryID: 1, key: "ABC123" };
  assert.equal(za.RoleStore.setRole(item, "main_pdf"), true);
  assert.equal(JSON.parse(stored)["1:ABC123"].role, "main_pdf");
});

test("role storage propagates preference write failures", () => {
  const za = {
    Log: { error() {}, warn() {} },
    Prefs: {
      getString() { return "{}"; },
      set() { return false; },
    },
  };
  loadModule("addon/content/modules/roleStore.js", baseContext(za));

  const item = { libraryID: 1, key: "ABC123" };
  assert.equal(za.RoleStore.setRole(item, "main_pdf"), false);
  assert.equal(za.RoleStore.rememberOriginalFilename(item, "paper.pdf"), false);
});

test("role operations stop when persistence fails", async () => {
  let renameCalled = false;
  const za = {
    Log: { error() {}, warn() {} },
    Roles: { isValid() { return true; }, all() { return [{ tag: "Main" }]; } },
    Compat: { isAttachment() { return true; } },
    RoleStore: {
      setRole() { return false; },
      clearRole() { return false; },
      getRole() { return null; },
    },
    Rename: {
      async renameForRole() {
        renameCalled = true;
        return { status: "renamed" };
      },
    },
  };
  loadModule("addon/content/modules/roleManager.js", baseContext(za));

  const item = {
    id: 1,
    getField() { return "Paper.pdf"; },
  };
  const setResult = await za.RoleManager.setRole(item, "main_pdf");
  const clearResult = await za.RoleManager.clearRole(item);

  assert.equal(setResult.reasonKey, "result.failed.persistence");
  assert.equal(clearResult.reasonKey, "result.failed.persistence");
  assert.equal(renameCalled, false);
});

test("filename metadata is literal and cannot expand replacement syntax or placeholders", () => {
  const za = { Log: { warn() {} }, Prefs: { DEFAULTS: {} }, Compat: {} };
  loadModule("addon/content/modules/filename.js", baseContext(za));
  assert.equal(za.Filename.render("{parentTitle}_{role}.pdf", {
    parentTitle: "Cost $& $$ $` $' {role}", role: "Main",
  }), "Cost $& $$ $` $' {role}_Main.pdf");
});

function titleContext(saveOK) {
  const za = {
    Log: { error() {}, warn() {} },
    Prefs: { getBool() { return true; } },
    Compat: {
      isAttachment() { return true; },
      async getParentItem() { return {}; },
      async saveItem() { return saveOK; },
    },
    RoleStore: { clearRole() { return true; }, setRole() { return true; } },
    Rename: { async renameForRole() { return { status: "skipped" }; } },
  };
  const ctx = baseContext(za);
  loadModule("addon/content/modules/roles.js", ctx);
  loadModule("addon/content/modules/roleManager.js", ctx);
  return za;
}

function titleItem(initial) {
  let title = initial;
  return { id: 1, getField() { return title; }, setField(field, value) { title = value; } };
}

test("role labels preserve user bracketed title content and normalize legacy labels", async () => {
  const za = titleContext(true);
  for (const initial of ["Study [2026].pdf", "Study [draft]", "Study [].pdf"]) {
    const item = titleItem(initial);
    await za.RoleManager.applyTitleDisplay(item, "supplement");
    await za.RoleManager.stripTitleDisplay(item);
    assert.equal(item.getField("title"), initial);
  }
  for (const initial of ["Study.pdf [Main]", "Study [Main].pdf"]) {
    const item = titleItem(initial);
    await za.RoleManager.applyTitleDisplay(item, "supplement");
    assert.equal(item.getField("title"), "Study [Supplement].pdf");
  }
});

test("failed title saves are reported for setting and clearing roles", async () => {
  const za = titleContext(false);
  assert.equal((await za.RoleManager.setRole(titleItem("Study.pdf"), "main_pdf")).status, "failed");
  assert.equal((await za.RoleManager.clearRole(titleItem("Study [Main].pdf"))).status, "failed");
});

test("PDF rename reports a title save failure even after the file was renamed", async () => {
  const za = {
    Log: { error() {}, warn() {} },
    Prefs: { getBool() { return true; }, getString() { return "{role}.pdf"; } },
    Compat: {
      isFileAttachment() { return true; }, isLinkedFileAttachment() { return false; },
      contentType() { return "application/pdf"; },
      async getParentItem() { return {}; }, async getFilePath() { return "/old.pdf"; },
      async fileExists() { return true; }, leafName() { return "old.pdf"; }, parentDir() { return "/"; },
      async renameAttachmentFile() { return { ok: true }; }, async saveItem() { return false; },
    },
    RoleStore: { rememberOriginalFilename() { return true; } },
    Roles: { filenameTag() { return "Main"; } },
    Filename: {
      render() { return "Main.pdf"; }, firstAuthorLastName() {}, year() {}, parentTitle() {},
      async ensureUnique() { return "Main.pdf"; },
    },
  };
  loadModule("addon/content/modules/rename.js", baseContext(za));
  const result = await za.Rename.renameForRole(titleItem("old.pdf"), "main_pdf");
  assert.equal(result.status, "failed");
  assert.equal(result.newName, "Main.pdf");
});

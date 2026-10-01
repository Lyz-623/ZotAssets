"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const ROOT = path.resolve(__dirname, "..");

function readJSON(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), "utf8"));
}

test("release metadata is synchronized for Zotero 10", () => {
  const pkg = readJSON("package.json");
  const manifest = readJSON("addon/manifest.json");
  const updates = readJSON("update.json").addons["zotassets@yunze.dev"].updates;
  const latest = updates.at(-1);

  assert.equal(pkg.version, "0.3.7");
  assert.equal(manifest.version, pkg.version);
  assert.match(manifest.description, /[\u3400-\u9fff]/);
  assert.equal(manifest.applications.zotero.strict_max_version, "10.0.*");
  assert.equal(latest.version, pkg.version);
  assert.equal(latest.applications.zotero.strict_max_version, "10.0.*");
  assert.equal(
    latest.update_link,
    `https://github.com/Lyz-623/ZotAssets/releases/download/v${pkg.version}/ZotAssets-${pkg.version}.xpi`
  );
});

"use strict";

// Read the same generated registry consumed by the Add-on Market client.
const pkg = require("../package.json");
const expected = process.env.ZOTASSETS_VERSION || pkg.version;
const url = "https://raw.githubusercontent.com/syt2/zotero-addons-scraper/publish/addon_infos.json";

async function main() {
  const response = await fetch(url + "?check=" + Date.now(), {
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Marketplace HTTP ${response.status}`);
  const entries = await response.json();
  const entry = entries.find((item) => item.repo === "Lyz-623/ZotAssets");
  const release = entry && entry.releases.find((item) => item.targetZoteroVersion === "10");
  const ready = !!release && release.xpiVersion === expected &&
    release.tagName === `v${expected}` && release.maxZoteroVersion === "10.0.*" &&
    release.xpiDownloadUrl.github === `https://github.com/Lyz-623/ZotAssets/releases/download/v${expected}/ZotAssets-${expected}.xpi` &&
    /[\u3400-\u9fff]/.test(release.description || "") &&
    /[\u3400-\u9fff]/.test(entry.description || "");
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), source: url,
    expected, ready, marketplaceVersion: release && release.xpiVersion,
    description: entry && entry.description }, null, 2));
  process.exitCode = ready ? 0 : 3;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

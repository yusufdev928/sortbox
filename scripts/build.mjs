// Builds dist/chrome and dist/firefox from the same source files.
// The only difference between the two is the manifest: Firefox runs the background
// as an event page (background.scripts) and needs an add-on ID.
// Usage: node scripts/build.mjs

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const dist = join(root, "dist");
const files = [
  "background.js", "classify.js", "store.js",
  "popup.html", "popup.js", "notes.html", "notes.js", "styles.css",
  "README.md", "LICENSE", "icons"
];

const base = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

const targets = {
  chrome: base,
  firefox: {
    ...base,
    background: { scripts: [base.background.service_worker], type: "module" },
    browser_specific_settings: {
      gecko: {
        id: "sortbox@sortbox.extension",
        strict_min_version: "128.0",
        data_collection_permissions: { required: ["none"] }
      }
    }
  }
};

rmSync(dist, { recursive: true, force: true });
for (const [name, manifest] of Object.entries(targets)) {
  const out = join(dist, name);
  mkdirSync(out, { recursive: true });
  for (const f of files) cpSync(join(root, f), join(out, f), { recursive: true });
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`built dist/${name}`);
}

writeFileSync(join(dist, "version.txt"), base.version);

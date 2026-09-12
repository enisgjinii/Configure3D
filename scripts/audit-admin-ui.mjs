import fs from "node:fs";
import path from "node:path";

const cssFiles = [
  "app/admin-resource.css",
  "app/product-workspace.css",
  "app/settings-dashboard.css",
  "app/studio-dashboard.css",
  "app/configure3d.css",
];
const failures = [];
for (const file of cssFiles) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
    if (Number(match[1]) < 12)
      failures.push(
        `${file}: font-size ${match[1]}px is below the 12px admin floor`,
      );
  }
  if (/text-transform:\s*uppercase/.test(source)) {
    failures.push(`${file}: custom uppercase admin labels are not allowed`);
  }
}

const routeDir = "app/routes";
for (const entry of fs.readdirSync(routeDir)) {
  if (!entry.startsWith("app.") || !entry.endsWith(".tsx")) continue;
  const file = path.join(routeDir, entry);
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/<s-page\b([^>]*)>/g)) {
    if (!/inlineSize="large"/.test(match[1])) {
      failures.push(`${file}: embedded s-page must use inlineSize="large"`);
    }
  }
}

if (failures.length) {
  console.error("Configure3D admin UI consistency audit failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(
  `Admin UI audit passed: ${cssFiles.length} CSS surfaces, readable type floor, sentence-case labels, consistent s-page width.`,
);

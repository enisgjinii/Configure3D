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
    if (Number(match[1]) < 12) {
      failures.push(
        `${file}: font-size ${match[1]}px is below the 12px embedded-admin floor`,
      );
    }
  }
  if (/text-transform:\s*uppercase/.test(source)) {
    failures.push(
      `${file}: custom uppercase embedded-admin labels are not allowed`,
    );
  }
}

const contractSource = fs.readFileSync("app/admin-resource.css", "utf8");
const requiredContractTokens = [
  "--c3d-ui-control-height: 40px",
  "--c3d-ui-caption: 12px",
  "--c3d-ui-body: 14px",
  "--c3d-ui-section-title: 15px",
  "--c3d-ui-page-title: 22px",
  "width: min(100%, 1280px)",
];
for (const token of requiredContractTokens) {
  if (!contractSource.includes(token)) {
    failures.push(
      `app/admin-resource.css: missing unified admin contract token: ${token}`,
    );
  }
}

if (/--c3d-admin-/.test(contractSource)) {
  failures.push(
    "app/admin-resource.css: legacy --c3d-admin-* tokens are forbidden; use the single --c3d-ui-* contract",
  );
}
for (const primitive of [
  ".c3d-resource-card-body",
  ".c3d-resource-card-footer",
  ".c3d-resource-subcard",
]) {
  if (!contractSource.includes(primitive)) {
    failures.push(
      `app/admin-resource.css: missing shared card primitive ${primitive}`,
    );
  }
}
for (const selector of [
  ".c3d-template-grid",
  ".c3d-template-card",
  ".c3d-template-apply",
  ".c3d-developer-grid",
  ".c3d-developer-form",
  ".c3d-developer-list",
  ".c3d-developer-row",
]) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const count = (
    contractSource.match(new RegExp(`^${escaped}\\s*\\{`, "gm")) ?? []
  ).length;
  if (count !== 1) {
    failures.push(
      `app/admin-resource.css: ${selector} must have exactly one canonical top-level definition (found ${count})`,
    );
  }
}

const routeDir = "app/routes";
const shellByRoute = new Map([
  ["app._index.tsx", "c3d-studio-dashboard"],
  ["app.settings.tsx", "c3d-settings-shell"],
  ["app.products.$id.tsx", "c3d-admin-shell"],
]);
const ignoredPageRoutes = new Set([
  "app.products.new.tsx",
  "app.products.$id.passport.tsx",
]);
let auditedRoutes = 0;

for (const entry of fs.readdirSync(routeDir)) {
  if (!entry.startsWith("app.") || !entry.endsWith(".tsx")) continue;
  const file = path.join(routeDir, entry);
  const source = fs.readFileSync(file, "utf8");

  for (const match of source.matchAll(/<s-page\b([^>]*)>/g)) {
    if (!/inlineSize="large"/.test(match[1])) {
      failures.push(`${file}: embedded s-page must use inlineSize="large"`);
    }
  }

  if (!source.includes("<s-page") || ignoredPageRoutes.has(entry)) continue;
  auditedRoutes += 1;
  const requiredShell = shellByRoute.get(entry) ?? "c3d-resource-page";
  const requiredTier = shellByRoute.has(entry)
    ? "c3d-layout-workbench"
    : [
          "app.analytics.tsx",
          "app.approvals.tsx",
          "app.developers.tsx",
          "app.library.tsx",
          "app.materials.tsx",
          "app.models.tsx",
          "app.performance.tsx",
          "app.production.tsx",
          "app.quotes.tsx",
          "app.roadmap.tsx",
          "app.templates.tsx",
        ].includes(entry)
      ? "c3d-layout-wide"
      : "c3d-layout-standard";
  const rootPattern =
    /className="(c3d-(?:resource-page|studio-dashboard|settings-shell|admin-shell)[^"]*)"/g;
  const roots = [...source.matchAll(rootPattern)].map((match) => match[1]);
  if (!roots.length) {
    failures.push(
      `${file}: page must use the shared ${requiredShell} shell so Shopify-admin spacing and typography remain consistent`,
    );
  }
  for (const root of roots) {
    if (!root.split(/\s+/).includes(requiredShell)) {
      failures.push(`${file}: root "${root}" must use ${requiredShell}`);
    }
    if (!root.split(/\s+/).includes(requiredTier)) {
      failures.push(
        `${file}: every render root must declare ${requiredTier}; found "${root}"`,
      );
    }
  }
}

const appShell = fs.readFileSync("app/routes/app.tsx", "utf8");
if (!appShell.includes('className="c3d-app-route"')) {
  failures.push(
    "app/routes/app.tsx: embedded routes must remain wrapped by c3d-app-route so the shared UI contract applies",
  );
}

if (failures.length) {
  console.error("Configure3D admin UI consistency audit failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  `Admin UI audit passed: ${cssFiles.length} CSS surfaces, ${auditedRoutes} embedded routes, one token namespace, canonical card anatomy, every render root tiered, readable type, sentence-case labels, and consistent Shopify-admin geometry.`,
);

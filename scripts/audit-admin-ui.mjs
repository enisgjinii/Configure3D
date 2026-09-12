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
  "--c3d-ui-control-height: 36px",
  "--c3d-ui-caption: 12px",
  "--c3d-ui-body: 13px",
  "--c3d-ui-section-title: 14px",
  "--c3d-ui-page-title: 20px",
  "width: min(100%, 1280px)",
];
for (const token of requiredContractTokens) {
  if (!contractSource.includes(token)) {
    failures.push(
      `app/admin-resource.css: missing unified admin contract token: ${token}`,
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
  if (!source.includes(`className="${requiredShell}`)) {
    failures.push(
      `${file}: page must use the shared ${requiredShell} shell so Shopify-admin spacing and typography remain consistent`,
    );
  }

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
  if (!source.includes(requiredTier)) {
    failures.push(
      `${file}: page must declare ${requiredTier} so composition geometry remains intentional across the app`,
    );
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
  `Admin UI audit passed: ${cssFiles.length} CSS surfaces, ${auditedRoutes} embedded routes, unified type/control/page contract, sentence-case labels, consistent shells and s-page width.`,
);

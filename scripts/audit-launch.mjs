import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

const toml = read("shopify.app.toml");
check(/embedded\s*=\s*true/.test(toml), "Shopify app must remain embedded.");
check(
  toml.includes('application_url = "https://configure3d.vercel.app"'),
  "Production application_url is missing.",
);
check(
  toml.includes('"https://configure3d.vercel.app/auth/callback"'),
  "Production auth callback is missing.",
);
check(
  toml.includes("[app_proxy]") && toml.includes('subpath = "configure3d"'),
  "Configure3D app proxy is missing.",
);
for (const topic of [
  "app/uninstalled",
  "app/scopes_update",
  "customers/data_request",
  "customers/redact",
  "shop/redact",
]) {
  check(toml.includes(topic), `Required webhook topic missing: ${topic}`);
}
for (const scope of [
  "read_products",
  "write_products",
  "read_files",
  "write_files",
  "read_cart_transforms",
  "write_cart_transforms",
]) {
  check(toml.includes(scope), `Required Shopify scope missing: ${scope}`);
}

const shopifyServer = read("app/shopify.server.ts");
check(
  shopifyServer.includes("AppDistribution.AppStore"),
  "Server distribution must be AppStore.",
);
check(
  (shopifyServer.match(/trialDays:\s*7/g) ?? []).length === 3,
  "All three paid plans must retain a 7-day trial.",
);
check(
  (shopifyServer.match(/BillingReplacementBehavior\.Standard/g) ?? [])
    .length === 3,
  "All monthly plans must define STANDARD replacement behavior.",
);
for (const price of [49, 99, 299])
  check(
    shopifyServer.includes(`amount: ${price}`),
    `Shopify billing amount missing: $${price}.`,
  );

const plans = read("app/saas/plans.ts");
for (const [name, price, productLimit, savedLimit] of [
  ["Starter", 49, 3, 500],
  ["Growth", 99, 15, 5000],
  ["Scale", 299, 100, 50000],
]) {
  check(plans.includes(`name: "${name}"`), `Plan missing: ${name}`);
  check(
    plans.includes(`monthlyUsd: ${price}`),
    `${name} monthly price is out of sync.`,
  );
  check(
    plans.includes(`productLimit: ${productLimit}`),
    `${name} product limit is out of sync.`,
  );
  check(
    plans.includes(`savedConfigurationLimit: ${savedLimit}`),
    `${name} saved configuration limit is out of sync.`,
  );
}
check(
  plans.includes("savedConfigurationCapacity"),
  "Saved configuration capacity enforcement helper is missing.",
);

for (const route of [
  "privacy",
  "terms",
  "support",
  "demo",
  "early-access",
  "health",
]) {
  const found =
    exists(`app/routes/${route}.tsx`) || exists(`app/routes/${route}.ts`);
  check(found, `Required public route missing: ${route}`);
}
check(
  exists("app/routes/apps.configure3d.configurations.ts"),
  "Signed saved-configuration app proxy route is missing.",
);
const savedProxy = read("app/routes/apps.configure3d.configurations.ts");
check(
  savedProxy.includes("currentAppInstallation"),
  "Persistent saved configurations must verify active Shopify billing.",
);
check(
  savedProxy.includes("hasDevelopmentBillingAccess"),
  "Saved-configuration billing bypass must remain explicitly dev-store scoped.",
);
check(
  exists("app/routes/apps.configure3d.artwork.ts"),
  "Signed customer-artwork app proxy route is missing.",
);

const versionSources = {
  vite: read("vite.runtime.config.ts"),
  runtime: read("runtime/storefront.ts"),
  demo: read("app/routes/demo.tsx"),
  theme: read("extensions/configure3d-theme/assets/configure3d.js"),
};
const versions = [];
for (const [name, source] of Object.entries(versionSources)) {
  const match = source.match(
    /configure3d-runtime\.v(\d+\.\d+\.\d+)|runtimeVersion:\s*"(\d+\.\d+\.\d+)"/,
  );
  const version = match?.[1] ?? match?.[2];
  check(Boolean(version), `Could not determine runtime version from ${name}.`);
  if (version) versions.push([name, version]);
}
check(
  new Set(versions.map(([, version]) => version)).size === 1,
  `Runtime versions disagree: ${versions.map(([name, version]) => `${name}=${version}`).join(", ")}`,
);

const listing = read("docs/app-store-listing.md");
for (const current of [
  "Starter — $49/month",
  "Growth — $99/month",
  "Scale — $299/month",
])
  check(listing.includes(current), `Listing pricing missing: ${current}`);
for (const stale of [
  "Starter — $39/month",
  "Pro — $129/month",
  "Business — $299/month",
])
  check(!listing.includes(stale), `Stale listing pricing remains: ${stale}`);
check(
  listing.includes("Online Store"),
  "Listing must disclose the Online Store requirement.",
);
check(
  listing.includes("1600 × 900"),
  "Screenshot plan must document Shopify's 1600 × 900 desktop image target.",
);

const review = read("docs/review-instructions.md");
for (const phrase of [
  "Online Store",
  "billing",
  "Theme App Extension",
  "screencast",
  "test credentials",
  "saved configuration",
])
  check(
    review.toLowerCase().includes(phrase.toLowerCase()),
    `Reviewer instructions missing: ${phrase}`,
  );

const support = read("app/routes/support.tsx");
check(
  support.includes("configurexk@gmail.com"),
  "Support email is missing from public support page.",
);
const recovery = read("app/components/AppRecoveryBoundary.tsx");
check(
  recovery.includes("Report issue"),
  "Recovery UI must link merchants to support.",
);

const appFiles = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (
      /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
      !entry.name.includes(".test.")
    )
      appFiles.push(full);
  }
};
walk(path.join(root, "app"));
const localStorageUsers = appFiles.filter((file) =>
  fs.readFileSync(file, "utf8").includes("localStorage"),
);
check(
  localStorageUsers.length === 0,
  `Embedded admin must not depend on localStorage: ${localStorageUsers.map((f) => path.relative(root, f)).join(", ")}`,
);

const packageJson = JSON.parse(read("package.json"));
const launchTests = packageJson.scripts?.["test:launch"] ?? "";
for (const testFile of [
  "app/lib/database-url.test.ts",
  "app/lib/admin-auth-deadline.server.test.ts",
  "app/lib/shopify-http.server.test.ts",
  "app/lib/error-recovery.test.ts",
  "app/saas/developer-platform.test.ts",
  "app/saas/team.test.ts",
  "app/saas/approval.test.ts",
  "app/saas/library.test.ts",
  "app/saas/plans.test.ts",
  "app/saas/merchant.test.ts",
  "app/saas/saved-configurations-route.test.ts",
])
  check(launchTests.includes(testFile), `Launch test suite missing: ${testFile}`);
check(
  packageJson.scripts?.["test:quality"]?.includes("npm run test:launch"),
  "test:quality must include the launch test suite.",
);

const ci = read(".github/workflows/ci.yml");
for (const command of [
  "npm run audit:ui",
  "npm run audit:launch",
  "npm run test:quality",
  "npm run build --workspace configure3d-pricing",
])
  check(ci.includes(command), `CI launch gate missing: ${command}`);

if (failures.length) {
  console.error(
    "Launch audit failed:\n" + failures.map((item) => `- ${item}`).join("\n"),
  );
  process.exit(1);
}
console.log(
  `Launch audit passed: Shopify config, billing, plan limits, public routes, runtime ${versions[0]?.[1] ?? "unknown"}, listing/reviewer docs, support, storage policy, and CI are synchronized.`,
);

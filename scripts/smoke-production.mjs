const base = (
  process.env.CONFIGURE3D_SMOKE_BASE || "https://configure3d.vercel.app"
).replace(/\/$/, "");
const cases = [
  ["/health", [200]],
  ["/privacy", [200]],
  ["/terms", [200]],
  ["/support", [200]],
  ["/demo", [200]],
  ["/early-access", [200]],
  ["/api/v1/products", [401]],
  ["/app/settings", [410]],
];
let failed = false;
for (const [path, expected] of cases) {
  try {
    const response = await fetch(`${base}${path}`, {
      redirect: "manual",
      headers: { "User-Agent": "Configure3D-production-smoke/1.0" },
    });
    const ok = expected.includes(response.status);
    console.log(`${ok ? "PASS" : "FAIL"} ${path} -> ${response.status}`);
    if (!ok) failed = true;
  } catch (error) {
    failed = true;
    console.error(
      `FAIL ${path} -> ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
try {
  const response = await fetch(`${base}/apps/configure3d/configurations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Configure3D-production-smoke/1.0",
    },
    body: JSON.stringify({
      intent: "load",
      productId: "gid://shopify/Product/1",
      publicId: "not-a-valid-token",
    }),
    redirect: "manual",
  });
  const protectedProxy = [400, 401, 403, 404].includes(response.status);
  console.log(
    `${protectedProxy ? "PASS" : "FAIL"} unsigned app proxy -> ${response.status}`,
  );
  if (!protectedProxy) failed = true;
} catch (error) {
  failed = true;
  console.error(
    `FAIL unsigned app proxy -> ${error instanceof Error ? error.message : String(error)}`,
  );
}
if (failed) process.exit(1);

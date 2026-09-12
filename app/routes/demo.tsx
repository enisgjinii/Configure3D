import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import "../legal.css";

const demos = {
  car: {
    name: "Toy Car",
    file: "/demo-models/toy-car.glb",
    note: "PBR · clearcoat · transmission · sheen",
    license: "CC0 · Khronos glTF Sample Assets",
  },
  fox: {
    name: "Animated Fox",
    file: "/demo-models/fox.glb",
    note: "Animation demo · Survey / Walk / Run",
    license: "CC0 + CC BY 4.0 components · Khronos glTF Sample Assets",
  },
  shoe: {
    name: "Materials Variants Shoe",
    file: "/demo-models/materials-variants-shoe.glb",
    note: "KHR_materials_variants · Beach / Midnight / Street",
    license: "CC BY 4.0 · © 2021 Shopify",
  },
  avocado: {
    name: "Avocado",
    file: "/demo-models/avocado.glb",
    note: "Textured PBR product asset",
    license: "CC0 · Khronos glTF Sample Assets",
  },
} as const;

type DemoKey = keyof typeof demos;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const requested = url.searchParams.get("model") as DemoKey | null;
  const key: DemoKey = requested && requested in demos ? requested : "car";
  return { key, demo: demos[key] };
};

export default function Demo() {
  const { key, demo } = useLoaderData<typeof loader>();

  useEffect(() => {
    if (document.querySelector("script[data-configure3d-demo-runtime]")) return;
    const script = document.createElement("script");
    script.src = "/runtime/configure3d-runtime.v1.5.5.js";
    script.async = true;
    script.dataset.configure3dDemoRuntime = "1";
    document.head.appendChild(script);
  }, []);
  const config = JSON.stringify({
    schemaVersion: 2,
    productName: demo.name,
    basePrice: 2499,
    currency: "USD",
    modelFilename: demo.file.split("/").pop(),
    personalization: {
      zones: [
        {
          id: "demo-front-print",
          name: "Front personalization",
          widthMm: 100,
          heightMm: 70,
          bleedMm: 3,
          dpi: 300,
          safeArea: { topMm: 5, rightMm: 5, bottomMm: 5, leftMm: 5 },
          backgroundColor: "#f7f7f5",
          layers: [
            {
              id: "demo-name",
              type: "text",
              label: "Custom name",
              xMm: 15,
              yMm: 26,
              widthMm: 70,
              heightMm: 14,
              rotationDeg: 0,
              opacity: 1,
              zIndex: 1,
              defaultText: "YOUR NAME",
              fontFamily: "Arial",
              fontSizeMm: 9,
              color: "#111111",
              align: "center",
            },
          ],
        },
      ],
    },
    decisionLens: {
      baselinePrice: 2499,
      currency: "USD",
      attributes: [
        {
          id: "demo-finish",
          label: "Finish package",
          choices: [
            {
              id: "standard",
              label: "Standard",
              priceDelta: 0,
              priceAfter: 2499,
              consequences: [],
            },
            {
              id: "premium",
              label: "Premium",
              priceDelta: 180,
              priceAfter: 2679,
              consequences: [
                "Shows premium trim",
                "Changes the included production parts",
              ],
            },
            {
              id: "minimal",
              label: "Minimal",
              priceDelta: -90,
              priceAfter: 2409,
              consequences: ["Hides decorative trim"],
            },
          ],
        },
      ],
    },
  });

  return (
    <main className="c3d-demo-page">
      <header className="c3d-demo-nav">
        <Link to="/" className="c3d-demo-brand">
          Configure3D
        </Link>
        <div>
          <a href="/support">Support</a>
          <a
            href="https://github.com/enisgjinii/Configure3D"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </header>

      <section className="c3d-demo-intro">
        <div>
          <p className="c3d-legal-kicker">LIVE ADVANCED RUNTIME</p>
          <h1>Try Configure3D without installing anything.</h1>
          <p>
            Rotate the product, jump between camera presets, inspect parts, test
            animation/material variants, take a PNG snapshot, go fullscreen, and
            share the configuration.
          </p>
        </div>
        <div className="c3d-demo-selector">
          {Object.entries(demos).map(([demoKey, item]) => (
            <Link
              key={demoKey}
              className={demoKey === key ? "active" : ""}
              to={`/demo?model=${demoKey}`}
            >
              <strong>{item.name}</strong>
              <span>{item.note}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="c3d-demo-runtime-card">
        <div
          data-configure3d-root
          data-variant-id="0"
          data-product-title={demo.name}
          data-product-price="249900"
          data-currency="USD"
          data-model-url={demo.file}
        >
          <script
            type="application/json"
            dangerouslySetInnerHTML={{ __html: config }}
          />
          <p>Loading Configure3D…</p>
        </div>
      </section>

      <footer className="c3d-demo-credits">
        <span>{demo.license}</span>
        <span>
          Demo assets are included for testing and demonstration with license
          details in the repository.
        </span>
      </footer>
    </main>
  );
}

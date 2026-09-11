import { useCallback, useEffect, useMemo, useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { ThreePreview, type MeshRule } from "../components/ThreePreview";
import "../configure3d.css";

type ProductRow = {
  id: string;
  title: string;
  handle: string;
  status: string;
  variantId: string | null;
  variantPrice: number;
  config: Configure3DConfig | null;
  model: {
    id: string;
    fileStatus: string;
    alt: string | null;
    url: string | null;
    mimeType: string | null;
    originalFileSize: number | null;
  } | null;
  modelUrl: string | null;
};

type Configure3DConfig = {
  schemaVersion: number;
  productName: string;
  basePrice: number;
  currency: string;
  meshes: MeshRule[];
  modelFilename?: string | null;
};

const DEMO_MODELS = [
  {
    id: "toy-car",
    name: "Toy Car",
    file: "/demo-models/toy-car.glb",
    filename: "toy-car.glb",
    tag: "PBR / clearcoat",
    license: "CC0",
    accent: "CAR",
  },
  {
    id: "fox",
    name: "Animated Fox",
    file: "/demo-models/fox.glb",
    filename: "fox.glb",
    tag: "3 animations",
    license: "CC BY 4.0",
    accent: "FOX",
  },
  {
    id: "shoe",
    name: "Variant Shoe",
    file: "/demo-models/materials-variants-shoe.glb",
    filename: "materials-variants-shoe.glb",
    tag: "material variants",
    license: "CC BY 4.0",
    accent: "SHOE",
  },
  {
    id: "avocado",
    name: "Avocado",
    file: "/demo-models/avocado.glb",
    filename: "avocado.glb",
    tag: "PBR textures",
    license: "CC0",
    accent: "AVO",
  },
] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  let response;
  try {
    response = await admin.graphql(
    `#graphql
      query Configure3DProducts {
        shop { name currencyCode }
        products(first: 50, sortKey: UPDATED_AT, reverse: true) {
          nodes {
            id
            title
            handle
            status
            variants(first: 1) { nodes { id price } }
            configure3dConfig: metafield(namespace: "configure3d", key: "config") {
              jsonValue
            }
            configure3dModel: metafield(namespace: "configure3d", key: "model") {
              reference {
                ... on GenericFile {
                  id
                  fileStatus
                  alt
                  url
                  mimeType
                  originalFileSize
                }
              }
            }
            configure3dModelUrl: metafield(namespace: "configure3d", key: "model_url") {
              value
            }
          }
        }
      }
    `,
    );
  } catch (caught) {
    console.error("Configure3D product loader failed", caught);
    return {
      currency: "USD",
      products: [] as ProductRow[],
      configuredCount: 0,
      shopName: "Shopify store",
      loadError: "Configure3D could not load product data from Shopify. Refresh the app, and contact support if the issue continues.",
    };
  }
  const payload = (await response.json()) as any;
  const currency = payload.data?.shop?.currencyCode ?? "USD";
  const shopName = payload.data?.shop?.name ?? "Shopify store";
  const products: ProductRow[] = (payload.data?.products?.nodes ?? [])
    .filter((product: any) => product.handle !== "configure3d-pricing-component")
    .map((product: any) => ({
    id: product.id,
    title: product.title,
    handle: product.handle,
    status: product.status,
    variantId: product.variants?.nodes?.[0]?.id ?? null,
    variantPrice: Number(product.variants?.nodes?.[0]?.price ?? 0),
    config: (product.configure3dConfig?.jsonValue as Configure3DConfig | undefined) ?? null,
    model: product.configure3dModel?.reference ?? null,
    modelUrl: product.configure3dModelUrl?.value ?? null,
  }));

  const configuredCount = products.filter((product) => Boolean(product.config)).length;
  return { currency, products, configuredCount, shopName, loadError: null as string | null };
};

function glbUrl(product: ProductRow | undefined) {
  return product?.model?.url ?? product?.modelUrl ?? null;
}

function mergeDetected(current: MeshRule[], detected: MeshRule[]) {
  const existing = new Map(current.map((rule) => [rule.name, rule]));
  return detected.map((rule) => existing.get(rule.name) ?? rule);
}

async function apiPost(values: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(values)) body.append(key, value);
  const response = await fetch("/api/configure3d", { method: "POST", body });
  const payload = await response.json();
  if (!response.ok || !payload.ok) {
    const detail = Array.isArray(payload.details)
      ? payload.details.map((item: any) => item.message).filter(Boolean).join(" · ")
      : "";
    throw new Error(detail || payload.error || "Configure3D request failed.");
  }
  return payload;
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function Index() {
  const { currency, products, configuredCount, shopName, loadError } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const [selectedId, setSelectedId] = useState(products[0]?.id ?? "");
  const selected = useMemo(() => products.find((product) => product.id === selectedId), [products, selectedId]);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [rules, setRules] = useState<MeshRule[]>([]);
  const [basePrice, setBasePrice] = useState(0);
  const [modelId, setModelId] = useState<string | null>(null);
  const [message, setMessage] = useState("Ready.");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!selected) return;
    setLocalFile(null);
    setModelId(selected.model?.id ?? null);
    setBasePrice(selected.config?.basePrice ?? selected.variantPrice);
    setRules(selected.config?.meshes ?? []);
    setMessage(selected.config ? "Saved Configure3D configuration loaded." : "Choose a GLB to configure this product.");
    setError(false);
  }, [selected?.id]);

  const handleDetected = useCallback((detected: MeshRule[]) => {
    setRules((current) => mergeDetected(current, detected));
  }, []);

  const configuredTotal = useMemo(
    () => basePrice + rules.reduce((sum, rule) => sum + (rule.visible ? Number(rule.price || 0) : 0), 0),
    [basePrice, rules],
  );

  const updateRule = (name: string, patch: Partial<MeshRule>) => {
    setRules((current) => current.map((rule) => (rule.name === name ? { ...rule, ...patch } : rule)));
  };


  const loadDemoModel = async (demo: (typeof DEMO_MODELS)[number]) => {
    setBusy(true);
    setError(false);
    setMessage(`Loading ${demo.name} demo…`);
    try {
      const response = await fetch(demo.file);
      if (!response.ok) throw new Error(`Demo asset failed (${response.status}).`);
      const blob = await response.blob();
      const file = new File([blob], demo.filename, { type: "model/gltf-binary" });
      setLocalFile(file);
      setModelId(null);
      setRules([]);
      setMessage(`${demo.name} loaded. Explore the studio controls, map prices, then publish if you want to use it on this product.`);
      shopify.toast.show(`${demo.name} demo loaded`);
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "Could not load the demo model.";
      setError(true);
      setMessage(reason);
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    if (!selected) return;
    setBusy(true);
    setError(false);
    try {
      setMessage("Checking Configure3D cart pricing…");
      await apiPost({ intent: "ensure-pricing" });

      let nextModelId = modelId;
      let nextModelUrl = glbUrl(selected);

      if (localFile) {
        setMessage("Preparing secure Shopify GLB upload…");
        const prepared = await apiPost({
          intent: "prepare-upload",
          filename: localFile.name,
          fileSize: String(localFile.size),
        });

        const upload = new FormData();
        for (const parameter of prepared.target.parameters) upload.append(parameter.name, parameter.value);
        upload.append("file", localFile);
        setMessage("Uploading GLB directly to Shopify CDN…");
        const uploadResponse = await fetch(prepared.target.url, { method: "POST", body: upload });
        if (!uploadResponse.ok) throw new Error(`Shopify staged upload failed (${uploadResponse.status}).`);

        setMessage("Registering GLB in Shopify Files…");
        const finalized = await apiPost({
          intent: "finalize-upload",
          filename: localFile.name,
          resourceUrl: prepared.target.resourceUrl,
        });
        const uploadedModelId = String(finalized.file.id);
        nextModelId = uploadedModelId;
        nextModelUrl = finalized.file.url ?? null;
        setModelId(uploadedModelId);

        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (finalized.file.fileStatus === "READY") break;
          await sleep(1100);
          const checked = await apiPost({ intent: "file-status", fileId: uploadedModelId });
          if (checked.file?.fileStatus === "FAILED") {
            const reason = checked.file.fileErrors?.map((item: any) => item.message).join(" · ");
            throw new Error(reason || "Shopify could not store this GLB.");
          }
          if (checked.file?.url) nextModelUrl = checked.file.url;
          if (checked.file?.fileStatus === "READY") break;
        }
      }

      if (!nextModelId || !nextModelUrl) throw new Error("Upload a GLB before publishing this product.");
      if (!rules.length) throw new Error("No configurable meshes were detected.");

      const config: Configure3DConfig = {
        schemaVersion: 1,
        productName: selected.title,
        basePrice: Number(basePrice || 0),
        currency,
        modelFilename: localFile?.name ?? selected.config?.modelFilename ?? null,
        meshes: rules.map((rule) => ({
          name: rule.name,
          visible: Boolean(rule.visible),
          color: rule.color || null,
          price: Number(rule.price || 0),
        })),
      };

      setMessage("Publishing configuration to this Shopify product…");
      await apiPost({
        intent: "save-config",
        productId: selected.id,
        modelId: nextModelId,
        modelUrl: nextModelUrl,
        config: JSON.stringify(config),
      });
      setMessage("Published. The product now owns its Configure3D model and rules.");
      shopify.toast.show("Configure3D published");
      revalidator.revalidate();
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "Unknown error";
      setError(true);
      setMessage(reason);
      shopify.toast.show("Configure3D publish failed", { isError: true });
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <s-page heading="Configure3D">
        <div className="c3d-load-error">
          <p className="c3d-eyebrow">CONNECTION ERROR</p>
          <h2>We couldn't load your Shopify products.</h2>
          <p>{loadError}</p>
          <div className="c3d-load-error-actions">
            <button className="c3d-button c3d-button-primary" type="button" onClick={() => revalidator.revalidate()}>Retry</button>
            <a className="c3d-button c3d-button-secondary" href="/support" target="_blank" rel="noreferrer">Support</a>
          </div>
        </div>
      </s-page>
    );
  }

  if (!products.length) {
    return (
      <s-page heading="Configure3D">
        <s-section heading="No products yet">
          <s-paragraph>Create a Shopify product first, then return here to attach a 3D configurator.</s-paragraph>
        </s-section>
      </s-page>
    );
  }

  return (
    <s-page heading="Configure3D">
      <div className="c3d-admin">
        <div className="c3d-hero">
          <div>
            <p className="c3d-eyebrow">3D COMMERCE ENGINE · V1.2</p>
            <h2>Turn a Shopify product into a live 3D configurator.</h2>
            <p>Choose a product, upload one GLB, map mesh visibility/colors and option prices, then publish the configuration to the storefront.</p>
          </div>
          <span className="c3d-status-pill">Shopify connected</span>
        </div>

        <div className="c3d-onboarding">
          <div>
            <p className="c3d-eyebrow">LAUNCH STATUS</p>
            <h3>{configuredCount ? `${configuredCount} product${configuredCount === 1 ? "" : "s"} configured` : "Create your first 3D product"}</h3>
            <p>{configuredCount ? `${shopName} is ready for more Configure3D products.` : "Pick a Shopify product, upload its GLB, publish the configuration, then add the Configure3D block in your product template."}</p>
          </div>
          <div className="c3d-onboarding-steps">
            <span className={products.length ? "done" : ""}>1. Product</span>
            <span className={configuredCount ? "done" : ""}>2. 3D config</span>
            <span>3. Theme block</span>
            <a href="/app/settings">Setup guide →</a>
          </div>
        </div>

        <div className="c3d-grid">
          <aside className="c3d-card">
            <div className="c3d-card-section">
              <p className="c3d-eyebrow">PRODUCT</p>
              <h3>Shopify source</h3>
              <div className="c3d-field">
                <label htmlFor="c3d-product">Product</label>
                <select id="c3d-product" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>{product.title} · {product.status}</option>
                  ))}
                </select>
              </div>
              <div className="c3d-field">
                <label htmlFor="c3d-base-price">Base price ({currency})</label>
                <input id="c3d-base-price" type="number" min="0" step="0.01" value={basePrice} onChange={(event) => setBasePrice(Number(event.target.value) || 0)} />
              </div>
              <div className="c3d-total">
                <span>Configured total</span>
                <strong>{new Intl.NumberFormat(undefined, { style: "currency", currency }).format(configuredTotal)}</strong>
              </div>
            </div>

            <div className="c3d-card-section">
              <div className="c3d-section-heading">
                <div>
                  <p className="c3d-eyebrow">DEMO GALLERY</p>
                  <h3>Try a real model</h3>
                </div>
                <span className="c3d-beta-pill">NEW</span>
              </div>
              <div className="c3d-demo-grid">
                {DEMO_MODELS.map((demo) => (
                  <button key={demo.id} type="button" className="c3d-demo-card" disabled={busy} onClick={() => loadDemoModel(demo)}>
                    <span className="c3d-demo-art">{demo.accent}</span>
                    <span className="c3d-demo-copy">
                      <strong>{demo.name}</strong>
                      <small>{demo.tag}</small>
                      <em>{demo.license}</em>
                    </span>
                  </button>
                ))}
              </div>
              <p className="c3d-demo-credit">Demo assets: Khronos glTF Sample Assets. Licensing shown per model.</p>
            </div>

            <div className="c3d-card-section">
              <p className="c3d-eyebrow">MODEL</p>
              <h3>Shopify-hosted GLB</h3>
              <label className="c3d-upload">
                <strong>{localFile ? "Replace GLB" : glbUrl(selected) ? "Replace current GLB" : "Upload .GLB"}</strong>
                <span>GLB is previewed locally, then uploaded securely to Shopify when you publish.</span>
                <input type="file" accept=".glb,model/gltf-binary" onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (!file) return;
                  if (!file.name.toLowerCase().endsWith(".glb")) {
                    setError(true);
                    setMessage("Configure3D currently accepts .glb files only.");
                    return;
                  }
                  setLocalFile(file);
                  setModelId(null);
                  setRules([]);
                  setError(false);
                  setMessage(`${file.name} loaded locally. Map its meshes, then publish.`);
                }} />
              </label>
              <div className="c3d-model-meta">
                <span>{localFile?.name ?? selected?.config?.modelFilename ?? (glbUrl(selected) ? "Shopify GLB" : "No model")}</span>
                <span>{rules.length} meshes</span>
              </div>
            </div>
          </aside>

          <section className="c3d-card">
            <ThreePreview sourceUrl={localFile ? null : glbUrl(selected)} localFile={localFile} rules={rules} onMeshesDetected={handleDetected} />
            <div className="c3d-view-footer">
              <div><small>Customer preview</small><strong>{selected?.title}</strong></div>
              <div style={{ textAlign: "right" }}><small>Live estimate</small><strong>{new Intl.NumberFormat(undefined, { style: "currency", currency }).format(configuredTotal)}</strong></div>
            </div>
          </section>

          <aside className="c3d-card c3d-right">
            <div className="c3d-card-section">
              <p className="c3d-eyebrow">MESH MAPPING</p>
              <h3>Parts & pricing</h3>
              {rules.length ? (
                <div className="c3d-meshes">
                  {rules.map((rule, index) => (
                    <div className="c3d-mesh" key={rule.name}>
                      <div className="c3d-mesh-top">
                        <label className="c3d-mesh-check">
                          <input type="checkbox" checked={rule.visible} onChange={(event) => updateRule(rule.name, { visible: event.target.checked })} />
                          <span>{rule.name}</span>
                        </label>
                        <small>{String(index + 1).padStart(2, "0")}</small>
                      </div>
                      <div className="c3d-mesh-controls">
                        <label>COLOR<input type="color" value={rule.color ?? "#808080"} disabled={!rule.color} onChange={(event) => updateRule(rule.name, { color: event.target.value })} /></label>
                        <label>PRICE +{currency}<input type="number" min="0" step="0.01" value={rule.price} onChange={(event) => updateRule(rule.name, { price: Number(event.target.value) || 0 })} /></label>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <div className="c3d-empty">Upload a GLB to detect configurable meshes.</div>}
            </div>

            <div className="c3d-card-section">
              <button className="c3d-button c3d-button-primary" type="button" disabled={busy || !selected} onClick={publish}>
                {busy ? "Publishing…" : "Upload & publish to product"}
              </button>
              <div className={`c3d-message${error ? " error" : ""}`}>{message}</div>
            </div>

            <div className="c3d-card-section">
              <p className="c3d-eyebrow">V1 CONTRACT</p>
              <ul className="c3d-checklist">
                <li>Shopify product binding</li>
                <li>GLB + Meshopt support</li>
                <li>Mesh visibility and colors</li>
                <li>Per-option checkout pricing</li>
                <li>Shopify Files/CDN storage</li>
                <li>Theme app block payload</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

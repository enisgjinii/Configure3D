import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import type {
  FinishPreset,
  MeshRule,
  ModelStats,
} from "../components/ThreePreview";
import "../configure3d.css";

const ThreePreview = lazy(() =>
  import("../components/ThreePreview").then((module) => ({
    default: module.ThreePreview,
  })),
);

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

type Configure3DFeatures = {
  explode: boolean;
  dimensions: boolean;
  hotspots: boolean;
  dimensionUnit: "mm" | "cm" | "m" | "in";
  dimensionScale: number;
  defaultCamera: "iso" | "front" | "side" | "top";
};

type Configure3DConfig = {
  schemaVersion: number;
  productName: string;
  basePrice: number;
  currency: string;
  meshes: MeshRule[];
  modelFilename?: string | null;
  features?: Configure3DFeatures;
};

const DEFAULT_FEATURES: Configure3DFeatures = {
  explode: true,
  dimensions: true,
  hotspots: true,
  dimensionUnit: "m",
  dimensionScale: 1,
  defaultCamera: "iso",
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
      loadError:
        "Configure3D could not load product data from Shopify. Refresh the app, and contact support if the issue continues.",
    };
  }
  const payload = (await response.json()) as any;
  const currency = payload.data?.shop?.currencyCode ?? "USD";
  const products: ProductRow[] = (payload.data?.products?.nodes ?? [])
    .filter(
      (product: any) => product.handle !== "configure3d-pricing-component",
    )
    .map((product: any) => ({
      id: product.id,
      title: product.title,
      handle: product.handle,
      status: product.status,
      variantId: product.variants?.nodes?.[0]?.id ?? null,
      variantPrice: Number(product.variants?.nodes?.[0]?.price ?? 0),
      config:
        (product.configure3dConfig?.jsonValue as
          Configure3DConfig | undefined) ?? null,
      model: product.configure3dModel?.reference ?? null,
      modelUrl: product.configure3dModelUrl?.value ?? null,
    }));

  const configuredCount = products.filter((product) =>
    Boolean(product.config),
  ).length;
  return {
    currency,
    products,
    configuredCount,
    loadError: null as string | null,
  };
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
      ? payload.details
          .map((item: any) => item.message)
          .filter(Boolean)
          .join(" · ")
      : "";
    throw new Error(detail || payload.error || "Configure3D request failed.");
  }
  return payload;
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function Index() {
  const { currency, products, configuredCount, loadError } =
    useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const [selectedId, setSelectedId] = useState(products[0]?.id ?? "");
  const selected = useMemo(
    () => products.find((product) => product.id === selectedId),
    [products, selectedId],
  );
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [rules, setRules] = useState<MeshRule[]>([]);
  const [basePrice, setBasePrice] = useState(0);
  const [modelId, setModelId] = useState<string | null>(null);
  const [message, setMessage] = useState("Ready.");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modelStats, setModelStats] = useState<ModelStats | null>(null);
  const [features, setFeatures] =
    useState<Configure3DFeatures>(DEFAULT_FEATURES);
  const historyRef = useRef<MeshRule[][]>([]);
  const futureRef = useRef<MeshRule[][]>([]);

  useEffect(() => {
    if (!selected) return;
    setLocalFile(null);
    setModelId(selected.model?.id ?? null);
    setBasePrice(selected.config?.basePrice ?? selected.variantPrice);
    setRules(selected.config?.meshes ?? []);
    setFeatures({ ...DEFAULT_FEATURES, ...(selected.config?.features ?? {}) });
    historyRef.current = [];
    futureRef.current = [];
    setModelStats(null);
    setMessage(
      selected.config
        ? "Saved Configure3D configuration loaded."
        : "Choose a GLB to configure this product.",
    );
    setError(false);
  }, [selected?.id]);

  const handleDetected = useCallback((detected: MeshRule[]) => {
    setRules((current) => mergeDetected(current, detected));
  }, []);

  const isRuleAvailable = useCallback(
    (rule: MeshRule, source = rules) => {
      if (!rule.requires) return true;
      return Boolean(
        source.find((candidate) => candidate.name === rule.requires)?.visible,
      );
    },
    [rules],
  );

  const configuredTotal = useMemo(
    () =>
      basePrice +
      rules.reduce(
        (sum, rule) =>
          sum +
          (rule.visible && isRuleAvailable(rule) ? Number(rule.price || 0) : 0),
        0,
      ),
    [basePrice, rules, isRuleAvailable],
  );

  const modelBytes =
    localFile?.size ?? selected?.model?.originalFileSize ?? null;
  const modelMegabytes = modelBytes ? modelBytes / 1024 / 1024 : null;
  const performanceState = useMemo(() => {
    const heavySize = modelMegabytes !== null && modelMegabytes > 15;
    const heavyGeometry = Boolean(modelStats && modelStats.triangles > 500_000);
    const mediumSize = modelMegabytes !== null && modelMegabytes > 5;
    const mediumGeometry = Boolean(
      modelStats && modelStats.triangles > 200_000,
    );
    if (heavySize || heavyGeometry)
      return {
        label: "Optimize",
        tone: "warning" as const,
        detail:
          "Large models can slow mobile storefronts. Target under 15 MB and 500k triangles; under 5 MB is ideal.",
      };
    if (mediumSize || mediumGeometry)
      return {
        label: "Good",
        tone: "info" as const,
        detail:
          "This model is usable. Further texture/geometry compression can improve mobile loading.",
      };
    if (modelBytes || modelStats)
      return {
        label: "Excellent",
        tone: "success" as const,
        detail: "This model is in a strong range for storefront performance.",
      };
    return null;
  }, [modelMegabytes, modelBytes, modelStats]);

  const updateRule = (name: string, patch: Partial<MeshRule>) => {
    setRules((current) => {
      historyRef.current.push(current.map((rule) => ({ ...rule })));
      if (historyRef.current.length > 60) historyRef.current.shift();
      futureRef.current = [];
      let next = current.map((rule) =>
        rule.name === name ? { ...rule, ...patch } : rule,
      );
      if (patch.visible === false) {
        const disabled = new Set([name]);
        let changed = true;
        while (changed) {
          changed = false;
          next = next.map((rule) => {
            if (rule.requires && disabled.has(rule.requires) && rule.visible) {
              disabled.add(rule.name);
              changed = true;
              return { ...rule, visible: false };
            }
            return rule;
          });
        }
      }
      return next;
    });
  };

  const undoRules = () => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    futureRef.current.push(rules.map((rule) => ({ ...rule })));
    setRules(previous);
  };

  const redoRules = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(rules.map((rule) => ({ ...rule })));
    setRules(next);
  };

  const loadDemoModel = async (demo: (typeof DEMO_MODELS)[number]) => {
    setBusy(true);
    setError(false);
    setMessage(`Loading ${demo.name} demo…`);
    try {
      const response = await fetch(demo.file);
      if (!response.ok)
        throw new Error(`Demo asset failed (${response.status}).`);
      const blob = await response.blob();
      const file = new File([blob], demo.filename, {
        type: "model/gltf-binary",
      });
      setLocalFile(file);
      setModelId(null);
      setRules([]);
      setModelStats(null);
      setMessage(
        `${demo.name} loaded. Explore the studio controls, map prices, then publish if you want to use it on this product.`,
      );
      shopify.toast.show(`${demo.name} demo loaded`);
    } catch (caught) {
      const reason =
        caught instanceof Error
          ? caught.message
          : "Could not load the demo model.";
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
        for (const parameter of prepared.target.parameters)
          upload.append(parameter.name, parameter.value);
        upload.append("file", localFile);
        setMessage("Uploading GLB directly to Shopify CDN…");
        const uploadResponse = await fetch(prepared.target.url, {
          method: "POST",
          body: upload,
        });
        if (!uploadResponse.ok)
          throw new Error(
            `Shopify staged upload failed (${uploadResponse.status}).`,
          );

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
          const checked = await apiPost({
            intent: "file-status",
            fileId: uploadedModelId,
          });
          if (checked.file?.fileStatus === "FAILED") {
            const reason = checked.file.fileErrors
              ?.map((item: any) => item.message)
              .join(" · ");
            throw new Error(reason || "Shopify could not store this GLB.");
          }
          if (checked.file?.url) nextModelUrl = checked.file.url;
          if (checked.file?.fileStatus === "READY") break;
        }
      }

      if (!nextModelId || !nextModelUrl)
        throw new Error("Upload a GLB before publishing this product.");
      if (!rules.length)
        throw new Error("No configurable meshes were detected.");

      const config: Configure3DConfig = {
        schemaVersion: 3,
        productName: selected.title,
        basePrice: Number(basePrice || 0),
        currency,
        modelFilename:
          localFile?.name ?? selected.config?.modelFilename ?? null,
        features,
        meshes: rules.map((rule) => ({
          name: rule.name,
          visible: Boolean(rule.visible),
          color: rule.color || null,
          price: Number(rule.price || 0),
          finish: rule.finish ?? "original",
          requires: rule.requires || null,
        })),
      };

      setMessage("Publishing configuration to this Shopify product…");
      await apiPost({
        intent: "save-config",
        productId: selected.id,
        productHandle: selected.handle,
        modelId: nextModelId,
        modelUrl: nextModelUrl,
        config: JSON.stringify(config),
        modelReport: JSON.stringify(
          modelStats
            ? {
                ...modelStats,
                ...(modelBytes ? { fileSizeBytes: modelBytes } : {}),
              }
            : null,
        ),
      });
      setMessage(
        "Published. The product now owns its Configure3D model and rules.",
      );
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
        <s-section>
          <s-banner
            tone="critical"
            heading="Configure3D couldn’t load your Shopify products"
          >
            <s-paragraph>{loadError}</s-paragraph>
            <s-stack direction="inline" gap="small-200">
              <s-button
                variant="primary"
                onClick={() => revalidator.revalidate()}
              >
                Retry
              </s-button>
              <s-button
                href="/support"
                target="auto"
                variant="tertiary"
                tone="neutral"
              >
                Support
              </s-button>
            </s-stack>
          </s-banner>
        </s-section>
      </s-page>
    );
  }

  if (!products.length) {
    return (
      <s-page heading="Configure3D">
        <s-section accessibilityLabel="No products empty state">
          <s-grid gap="base" justifyItems="center" paddingBlock="large-400">
            <s-grid justifyItems="center" maxInlineSize="480px" gap="base">
              <s-stack alignItems="center">
                <s-heading>No products yet</s-heading>
                <s-paragraph>
                  Create a Shopify product first, then return here to attach a
                  3D configurator.
                </s-paragraph>
              </s-stack>
              <s-button
                variant="primary"
                onClick={() =>
                  shopify.intents?.invoke?.("create:shopify/Product")
                }
              >
                Create product
              </s-button>
            </s-grid>
          </s-grid>
        </s-section>
      </s-page>
    );
  }

  const productOptions = products.map((product) => ({
    value: product.id,
    label: `${product.title} · ${product.status}`,
  }));

  const handleDropZone = (event: any) => {
    const file = Array.from(event.currentTarget.files ?? [])[0] as
      File | undefined;
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".glb")) {
      setError(true);
      setMessage("Configure3D currently accepts .glb files only.");
      return;
    }
    setLocalFile(file);
    setModelId(null);
    setRules([]);
    setModelStats(null);
    setError(false);
    setMessage(
      `${file.name} loaded locally. Configure its parts, then publish.`,
    );
  };

  return (
    <s-page heading="Configure3D">
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={busy || !selected}
        onClick={publish}
      >
        {busy ? "Publishing…" : "Publish configuration"}
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/demo"
        target="auto"
        variant="tertiary"
      >
        Live demo
      </s-button>

      <s-section>
        <s-grid
          gridTemplateColumns="@container (inline-size <= 600px) 1fr, 1fr auto"
          gap="base"
          alignItems="center"
        >
          <s-grid gap="small-200">
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-heading>3D product configurator</s-heading>
              <s-badge tone="success">Connected</s-badge>
              <s-badge>V1.4</s-badge>
            </s-stack>
            <s-paragraph>
              Configure a product, preview it in real time, price its options,
              and publish the experience to your Shopify product page.
            </s-paragraph>
          </s-grid>
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-badge tone={configuredCount ? "success" : "info"}>
              {configuredCount} configured
            </s-badge>
            <s-button href="/app/settings" variant="tertiary" tone="neutral">
              Setup guide
            </s-button>
          </s-stack>
        </s-grid>
      </s-section>

      <s-query-container>
        <s-grid
          gridTemplateColumns="@container (inline-size <= 1080px) 1fr, minmax(300px, 360px) minmax(0, 1fr)"
          gap="base"
        >
          <s-grid gap="base">
            <s-section heading="Product">
              <s-stack gap="base">
                <s-select
                  label="Shopify product"
                  value={selectedId}
                  onChange={(event: any) =>
                    setSelectedId(event.currentTarget.value)
                  }
                >
                  {productOptions.map((option) => (
                    <s-option key={option.value} value={option.value}>
                      {option.label}
                    </s-option>
                  ))}
                </s-select>
                {selected && (
                  <s-button
                    href={`/app/products/new?shopifyProductId=${encodeURIComponent(selected.id)}`}
                    variant="tertiary"
                    tone="neutral"
                  >
                    Open product workspace
                  </s-button>
                )}
                <s-number-field
                  label={`Base price (${currency})`}
                  value={String(basePrice)}
                  min={0}
                  step={0.01}
                  onInput={(event: any) =>
                    setBasePrice(Number(event.currentTarget.value) || 0)
                  }
                />
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-grid
                    gridTemplateColumns="1fr auto"
                    gap="base"
                    alignItems="center"
                  >
                    <s-text>Configured total</s-text>
                    <s-heading>
                      {new Intl.NumberFormat(undefined, {
                        style: "currency",
                        currency,
                      }).format(configuredTotal)}
                    </s-heading>
                  </s-grid>
                </s-box>
              </s-stack>
            </s-section>

            <s-section heading="3D model">
              <s-stack gap="base">
                <s-drop-zone
                  label={
                    localFile
                      ? "Replace GLB"
                      : glbUrl(selected)
                        ? "Replace current GLB"
                        : "Upload GLB"
                  }
                  accessibilityLabel="Upload a binary glTF product model"
                  accept=".glb,model/gltf-binary"
                  disabled={busy}
                  onChange={handleDropZone}
                  onInput={handleDropZone}
                  onDropRejected={() => {
                    setError(true);
                    setMessage("Only .glb files are supported.");
                  }}
                />
                <s-grid
                  gridTemplateColumns="1fr auto"
                  gap="base"
                  alignItems="center"
                >
                  <s-text color="subdued">
                    {localFile?.name ??
                      selected?.config?.modelFilename ??
                      (glbUrl(selected)
                        ? "Shopify-hosted GLB"
                        : "No model selected")}
                  </s-text>
                  <s-stack direction="inline" gap="small-100">
                    {modelMegabytes !== null && (
                      <s-badge>
                        {modelMegabytes < 0.1
                          ? `${Math.round((modelBytes ?? 0) / 1024)} KB`
                          : `${modelMegabytes.toFixed(1)} MB`}
                      </s-badge>
                    )}
                    <s-badge>{rules.length} parts</s-badge>
                    {performanceState && (
                      <s-badge tone={performanceState.tone}>
                        {performanceState.label}
                      </s-badge>
                    )}
                  </s-stack>
                </s-grid>
                {modelStats && (
                  <s-stack direction="inline" gap="small-100">
                    <s-badge>
                      {modelStats.triangles.toLocaleString()} triangles
                    </s-badge>
                    <s-badge>{modelStats.materials} materials</s-badge>
                    {modelStats.animations > 0 && (
                      <s-badge>
                        {modelStats.animations} animations
                      </s-badge>
                    )}
                    {modelStats.dimensions && (
                      <s-badge>
                        {modelStats.dimensions.width.toFixed(2)} ×{" "}
                        {modelStats.dimensions.height.toFixed(2)} ×{" "}
                        {modelStats.dimensions.depth.toFixed(2)}
                      </s-badge>
                    )}
                  </s-stack>
                )}
                {performanceState && performanceState.label !== "Excellent" && (
                  <s-banner tone={performanceState.tone}>
                    <s-paragraph>{performanceState.detail}</s-paragraph>
                  </s-banner>
                )}
              </s-stack>
            </s-section>

            <s-section heading="Demo models">
              <s-grid
                gridTemplateColumns="repeat(2, minmax(0, 1fr))"
                gap="small-200"
              >
                {DEMO_MODELS.map((demo) => (
                  <s-clickable
                    key={demo.id}
                    onClick={() => loadDemoModel(demo)}
                    disabled={busy}
                    accessibilityLabel={`Load ${demo.name} demo model`}
                  >
                    <s-box
                      padding="base"
                      background="subdued"
                      borderRadius="base"
                    >
                      <s-grid gap="small-100">
                        <s-stack
                          direction="inline"
                          gap="small-100"
                          alignItems="center"
                        >
                          <s-badge>{demo.accent}</s-badge>
                          <s-text type="strong">{demo.name}</s-text>
                        </s-stack>
                        <s-text color="subdued">{demo.tag}</s-text>
                        <s-text color="subdued">{demo.license}</s-text>
                      </s-grid>
                    </s-box>
                  </s-clickable>
                ))}
              </s-grid>
              <s-box paddingBlockStart="small-200">
                <s-text color="subdued">
                  Demo assets are from Khronos glTF Sample Assets; attribution
                  details are stored with the project.
                </s-text>
              </s-box>
            </s-section>
          </s-grid>

          <s-grid gap="base">
            <s-section heading="Live preview">
              <div className="c3d-preview-frame">
                <Suspense
                  fallback={
                    <div className="c3d-preview-loading">
                      <s-paragraph>Loading 3D studio…</s-paragraph>
                    </div>
                  }
                >
                  <ThreePreview
                    sourceUrl={localFile ? null : glbUrl(selected)}
                    localFile={localFile}
                    rules={rules}
                    onMeshesDetected={handleDetected}
                    onStats={setModelStats}
                    enableExplode={features.explode}
                    showDimensions={features.dimensions}
                    dimensionUnit={features.dimensionUnit}
                    dimensionScale={features.dimensionScale}
                    defaultCamera={features.defaultCamera}
                  />
                </Suspense>
              </div>
              <s-box paddingBlockStart="base">
                <s-grid
                  gridTemplateColumns="1fr auto"
                  gap="base"
                  alignItems="center"
                >
                  <s-grid gap="small-100">
                    <s-text color="subdued">Customer preview</s-text>
                    <s-text type="strong">{selected?.title}</s-text>
                  </s-grid>
                  <s-grid gap="small-100" justifyItems="end">
                    <s-text color="subdued">Live estimate</s-text>
                    <s-heading>
                      {new Intl.NumberFormat(undefined, {
                        style: "currency",
                        currency,
                      }).format(configuredTotal)}
                    </s-heading>
                  </s-grid>
                </s-grid>
              </s-box>
            </s-section>

            <s-section heading="Advanced experience">
              <s-grid
                gridTemplateColumns="repeat(3, minmax(0, 1fr))"
                gap="base"
              >
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-checkbox
                    label="Explode view"
                    checked={features.explode}
                    onChange={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        explode: event.currentTarget.checked,
                      }))
                    }
                  />
                  <s-text color="subdued">
                    Lets customers separate parts visually for inspection.
                  </s-text>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-checkbox
                    label="Live dimensions"
                    checked={features.dimensions}
                    onChange={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        dimensions: event.currentTarget.checked,
                      }))
                    }
                  />
                  <s-text color="subdued">
                    Shows the model bounding dimensions in the 3D HUD.
                  </s-text>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-checkbox
                    label="Part hotspots"
                    checked={features.hotspots}
                    onChange={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        hotspots: event.currentTarget.checked,
                      }))
                    }
                  />
                  <s-text color="subdued">
                    Clicking a mesh reveals its focused part label.
                  </s-text>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-select
                    label="Default camera"
                    value={features.defaultCamera}
                    onChange={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        defaultCamera: event.currentTarget.value,
                      }))
                    }
                  >
                    <s-option value="iso">Isometric</s-option>
                    <s-option value="front">Front</s-option>
                    <s-option value="side">Side</s-option>
                    <s-option value="top">Top</s-option>
                  </s-select>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-select
                    label="Dimension unit"
                    value={features.dimensionUnit}
                    onChange={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        dimensionUnit: event.currentTarget.value,
                      }))
                    }
                  >
                    <s-option value="mm">Millimetres</s-option>
                    <s-option value="cm">Centimetres</s-option>
                    <s-option value="m">Metres</s-option>
                    <s-option value="in">Inches</s-option>
                  </s-select>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <s-number-field
                    label={`Scale · 1 model unit = X ${features.dimensionUnit}`}
                    value={String(features.dimensionScale)}
                    min={0.0001}
                    step={0.1}
                    onInput={(event: any) =>
                      setFeatures((current) => ({
                        ...current,
                        dimensionScale: Math.max(
                          Number(event.currentTarget.value) || 1,
                          0.0001,
                        ),
                      }))
                    }
                  />
                </s-box>
              </s-grid>
            </s-section>

            <s-section heading="Parts and pricing">
              <s-box paddingBlockEnd="base">
                <s-stack direction="inline" gap="small-100">
                  <s-button
                    variant="tertiary"
                    tone="neutral"
                    disabled={!historyRef.current.length}
                    onClick={undoRules}
                  >
                    Undo
                  </s-button>
                  <s-button
                    variant="tertiary"
                    tone="neutral"
                    disabled={!futureRef.current.length}
                    onClick={redoRules}
                  >
                    Redo
                  </s-button>
                  <s-badge>
                    {rules.filter((rule) => rule.requires).length} rules
                  </s-badge>
                </s-stack>
              </s-box>
              {rules.length ? (
                <s-grid gap="small-200">
                  {rules.map((rule, index) => (
                    <s-box
                      key={rule.name}
                      padding="base"
                      border="base"
                      borderRadius="base"
                    >
                      <s-grid gap="base">
                        <s-grid
                          gridTemplateColumns="1fr auto"
                          gap="base"
                          alignItems="center"
                        >
                          <s-checkbox
                            label={rule.name}
                            checked={rule.visible}
                            onChange={(event: any) =>
                              updateRule(rule.name, {
                                visible: event.currentTarget.checked,
                              })
                            }
                          />
                          <s-badge>
                            {String(index + 1).padStart(2, "0")}
                          </s-badge>
                        </s-grid>
                        <s-grid
                          gridTemplateColumns="repeat(2, minmax(0, 1fr))"
                          gap="base"
                        >
                          <s-color-field
                            label="Color"
                            value={rule.color ?? "#808080"}
                            disabled={!rule.color}
                            onChange={(event: any) =>
                              updateRule(rule.name, {
                                color: event.currentTarget.value,
                              })
                            }
                          />
                          <s-number-field
                            label={`Price +${currency}`}
                            value={String(rule.price)}
                            min={0}
                            step={0.01}
                            onInput={(event: any) =>
                              updateRule(rule.name, {
                                price: Number(event.currentTarget.value) || 0,
                              })
                            }
                          />
                          <s-select
                            label="Finish"
                            value={rule.finish ?? "original"}
                            onChange={(event: any) =>
                              updateRule(rule.name, {
                                finish: event.currentTarget
                                  .value as FinishPreset,
                              })
                            }
                          >
                            <s-option value="original">Original PBR</s-option>
                            <s-option value="matte">Matte</s-option>
                            <s-option value="gloss">Gloss</s-option>
                            <s-option value="metal">Metal</s-option>
                            <s-option value="glass">Glass</s-option>
                          </s-select>
                          <s-select
                            label="Requires"
                            value={rule.requires ?? ""}
                            onChange={(event: any) =>
                              updateRule(rule.name, {
                                requires: event.currentTarget.value || null,
                              })
                            }
                          >
                            <s-option value="">Always available</s-option>
                            {rules
                              .filter(
                                (candidate) => candidate.name !== rule.name,
                              )
                              .map((candidate) => (
                                <s-option
                                  key={candidate.name}
                                  value={candidate.name}
                                >
                                  {candidate.name}
                                </s-option>
                              ))}
                          </s-select>
                        </s-grid>
                        {rule.requires && !isRuleAvailable(rule) && (
                          <s-banner tone="warning">
                            <s-paragraph>
                              Unavailable until {rule.requires} is enabled.
                            </s-paragraph>
                          </s-banner>
                        )}
                      </s-grid>
                    </s-box>
                  ))}
                </s-grid>
              ) : (
                <s-box padding="large" background="subdued" borderRadius="base">
                  <s-stack alignItems="center" gap="small-200">
                    <s-heading>No configurable parts detected</s-heading>
                    <s-paragraph>
                      Upload a GLB or choose a demo model to detect meshes
                      automatically.
                    </s-paragraph>
                  </s-stack>
                </s-box>
              )}
            </s-section>

            <s-section heading="Publish">
              <s-stack gap="base">
                <s-banner tone={error ? "critical" : busy ? "info" : "success"}>
                  <s-paragraph>{message}</s-paragraph>
                </s-banner>
                <s-button
                  variant="primary"
                  disabled={busy || !selected}
                  onClick={publish}
                >
                  {busy ? "Publishing…" : "Upload and publish to product"}
                </s-button>
                <s-stack direction="inline" gap="small-200">
                  <s-badge tone="success">Shopify Files</s-badge>
                  <s-badge tone="success">Cart pricing</s-badge>
                  <s-badge tone="success">Theme app block</s-badge>
                  <s-badge tone="success">Meshopt</s-badge>
                </s-stack>
              </s-stack>
            </s-section>
          </s-grid>
        </s-grid>
      </s-query-container>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);

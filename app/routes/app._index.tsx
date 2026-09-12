import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ClientLoaderFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { data, redirect, useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { ensureMerchantAccount } from "../saas/merchant.server";
import {
  invalidateClientRouteCache,
  loadClientRouteData,
} from "../lib/client-route-cache";
import prisma from "../db.server";
import { PERFORMANCE_BUDGETS } from "../performance-budgets";
import { getOrLoadServerCache } from "../lib/server-cache";
import type {
  FinishPreset,
  MeshRule,
  ModelStats,
} from "../components/ThreePreview";
import {
  SectionErrorBoundary,
  StageSkeleton,
} from "../components/SectionErrorBoundary";
import { HelpLabel, HelpTip } from "../components/HelpTip";
import {
  clearExpiredClientCache,
  getStaleWhileRevalidateClientCache,
  setClientCache,
} from "../lib/client-cache";
import "../configure3d.css";
import "../studio-dashboard.css";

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
  configured: boolean;
};

type ProductDetail = {
  id: string;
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

type SelectedProduct = ProductRow & ProductDetail;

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
  const startedAt = performance.now();
  const authStartedAt = performance.now();
  const { admin, session } = await authenticate.admin(request);
  const authMs = performance.now() - authStartedAt;
  const existingAccount = await prisma.merchantAccount.findUnique({
    where: { shop: session.shop },
    select: { shop: true },
  });
  if (!existingAccount) {
    const existingProducts = await prisma.configuratorProduct.count({
      where: { shop: session.shop },
    });
    await ensureMerchantAccount({ shop: session.shop });
    if (existingProducts === 0) throw redirect("/app/onboarding");
  }
  const shopifyStartedAt = performance.now();

  try {
    const cached = await getOrLoadServerCache(
      `shopify:studio-products:${session.shop}`,
      async () => {
        const response = await admin.graphql(
          `#graphql
            query Configure3DProducts {
              shop { name currencyCode }
              products(first: 50, sortKey: UPDATED_AT, reverse: true) {
                nodes {
                  id
                  title
                  handle
                  status
                  configure3dConfig: metafield(namespace: "configure3d", key: "config") {
                    id
                  }
                }
              }
            }
          `,
        );
        const payload = (await response.json()) as any;
        const currency = payload.data?.shop?.currencyCode ?? "USD";
        const products: ProductRow[] = (payload.data?.products?.nodes ?? [])
          .filter(
            (product: any) =>
              product.handle !== "configure3d-pricing-component",
          )
          .map((product: any) => ({
            id: product.id,
            title: product.title,
            handle: product.handle,
            status: product.status,
            configured: Boolean(product.configure3dConfig?.id),
          }));
        return { currency, products };
      },
      30_000,
    );

    const { currency, products } = cached.value;
    const configuredCount = products.filter(
      (product) => product.configured,
    ).length;
    const shopifyMs = performance.now() - shopifyStartedAt;
    const totalMs = performance.now() - startedAt;
    return data(
      {
        currency,
        products,
        configuredCount,
        loadError: null as string | null,
      },
      {
        headers: {
          "Server-Timing": `auth;dur=${authMs.toFixed(1)}, shopify;dur=${shopifyMs.toFixed(1)};desc="${cached.status}", loader;dur=${totalMs.toFixed(1)}`,
          "X-Configure3D-Cache": cached.status,
        },
      },
    );
  } catch (caught) {
    console.error("Configure3D product loader failed", caught);
    const totalMs = performance.now() - startedAt;
    return data(
      {
        currency: "USD",
        products: [] as ProductRow[],
        configuredCount: 0,
        loadError:
          "Configure3D could not load product data from Shopify. Refresh the app, and contact support if the issue continues.",
      },
      {
        headers: {
          "Server-Timing": `auth;dur=${authMs.toFixed(1)}, shopify;dur=${(performance.now() - shopifyStartedAt).toFixed(1)}, loader;dur=${totalMs.toFixed(1)}`,
        },
      },
    );
  }
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("studio", () => serverLoader(), 10000, 60000);

function glbUrl(product: SelectedProduct | undefined) {
  return product?.model?.url ?? product?.modelUrl ?? null;
}

function productDetailCacheKey(productId: string) {
  return `studio:product-detail:${productId}`;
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
  invalidateClientRouteCache();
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

  useEffect(() => {
    const preload = () => {
      clearExpiredClientCache();
      void import("../components/ThreePreview");
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      const id = idleWindow.requestIdleCallback(preload, { timeout: 1200 });
      return () => idleWindow.cancelIdleCallback?.(id);
    }
    const timeout = window.setTimeout(preload, 350);
    return () => window.clearTimeout(timeout);
  }, []);
  const [selectedId, setSelectedId] = useState(products[0]?.id ?? "");
  const selectedSummary = useMemo(
    () => products.find((product) => product.id === selectedId),
    [products, selectedId],
  );
  const [detailCache, setDetailCache] = useState<Record<string, ProductDetail>>(
    {},
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const selected = useMemo<SelectedProduct | undefined>(() => {
    if (!selectedSummary) return undefined;
    const detail = detailCache[selectedSummary.id];
    if (!detail) return undefined;
    return { ...selectedSummary, ...detail };
  }, [detailCache, selectedSummary]);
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
    if (!selectedSummary) return;
    let cancelled = false;

    const applyDetail = (detail: ProductDetail) => {
      setModelId(detail.model?.id ?? null);
      setBasePrice(detail.config?.basePrice ?? detail.variantPrice);
      setRules(detail.config?.meshes ?? []);
      setFeatures({ ...DEFAULT_FEATURES, ...(detail.config?.features ?? {}) });
      setMessage(
        detail.config
          ? "Saved Configure3D configuration loaded."
          : "Choose a GLB to configure this product.",
      );
    };

    setLocalFile(null);
    setModelStats(null);
    setError(false);
    historyRef.current = [];
    futureRef.current = [];

    const cached = detailCache[selectedSummary.id];
    if (cached) {
      applyDetail(cached);
      setDetailLoading(false);
      return;
    }

    setDetailLoading(true);
    setModelId(null);
    setRules([]);
    setFeatures(DEFAULT_FEATURES);
    setMessage("Loading product configuration…");

    getStaleWhileRevalidateClientCache<ProductDetail>(
      productDetailCacheKey(selectedSummary.id),
      async () => {
        const payload = await apiPost({
          intent: "product-detail",
          productId: selectedSummary.id,
        });
        return payload.product as ProductDetail;
      },
      {
        ttlMs: 45_000,
        staleMs: 5 * 60_000,
        onRefresh: (detail) => {
          if (cancelled) return;
          setDetailCache((current) => ({
            ...current,
            [selectedSummary.id]: detail,
          }));
          applyDetail(detail);
        },
      },
    )
      .then((detail) => {
        if (cancelled) return;
        setDetailCache((current) => ({
          ...current,
          [selectedSummary.id]: detail,
        }));
        applyDetail(detail);
      })
      .catch((caught) => {
        if (cancelled) return;
        const reason =
          caught instanceof Error
            ? caught.message
            : "Could not load product configuration.";
        setError(true);
        setMessage(reason);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // Detail cache is intentionally read once per product selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSummary?.id]);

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
      if (modelBytes && modelBytes > PERFORMANCE_BUDGETS.modelMaximumBytes) {
        throw new Error(
          `Model is ${(modelBytes / 1024 / 1024).toFixed(1)} MB. Optimize it below ${Math.round(PERFORMANCE_BUDGETS.modelMaximumBytes / 1024 / 1024)} MB before publishing.`,
        );
      }
      if (
        modelStats &&
        modelStats.triangles > PERFORMANCE_BUDGETS.modelMaximumTriangles
      ) {
        throw new Error(
          `Model has ${modelStats.triangles.toLocaleString()} triangles. Optimize it below ${PERFORMANCE_BUDGETS.modelMaximumTriangles.toLocaleString()} triangles before publishing.`,
        );
      }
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
      const persistedDetail: ProductDetail = {
        id: selected.id,
        variantId: selected.variantId,
        variantPrice: selected.variantPrice,
        config,
        modelUrl: nextModelUrl,
        model: selected.model
          ? {
              ...selected.model,
              id: nextModelId,
              url: nextModelUrl,
              fileStatus: "READY",
              originalFileSize: modelBytes ?? selected.model.originalFileSize,
            }
          : {
              id: nextModelId,
              fileStatus: "READY",
              alt: localFile?.name ?? null,
              url: nextModelUrl,
              mimeType: "model/gltf-binary",
              originalFileSize: modelBytes,
            },
      };
      setClientCache(productDetailCacheKey(selected.id), persistedDetail);
      setDetailCache((current) => ({
        ...current,
        [selected.id]: persistedDetail,
      }));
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
      <s-page heading="Configure3D" inlineSize="large">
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
      <s-page heading="Configure3D" inlineSize="large">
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
    <s-page heading="Configure3D" inlineSize="large">
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={busy || detailLoading || !selected}
        onClick={publish}
      >
        {busy ? "Publishing…" : "Publish"}
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/demo"
        target="auto"
        variant="tertiary"
      >
        Live demo
      </s-button>

      <div className="c3d-studio-dashboard c3d-layout-workbench">
        <header className="c3d-studio-header">
          <div className="c3d-studio-titleblock">
            <div className="c3d-studio-eyebrow">Product studio</div>
            <div className="c3d-studio-titleline">
              <h2>{selectedSummary?.title ?? "Select a product"}</h2>
              <span className="c3d-studio-status is-live">Connected</span>
              <HelpTip label="Connected status">
                Configure3D is authenticated to this Shopify store and can read
                the selected product. Publishing still runs QA, billing, and
                model-budget checks.
              </HelpTip>
            </div>
            <p>
              Build the model, customer experience, and pricing in one
              workspace.
            </p>
          </div>
          <div className="c3d-studio-header-actions">
            <div className="c3d-studio-product-select">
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
            </div>
            {selectedSummary && (
              <s-button
                href={`/app/products/new?shopifyProductId=${encodeURIComponent(selectedSummary.id)}`}
                variant="tertiary"
                tone="neutral"
              >
                Product workspace
              </s-button>
            )}
          </div>
        </header>

        <div className="c3d-studio-kpis">
          <div className="c3d-studio-kpi">
            <HelpLabel help="Products that already have a persisted Configure3D configuration in this store.">
              Configured products
            </HelpLabel>
            <strong>{configuredCount}</strong>
            <small>of {products.length} products</small>
          </div>
          <div className="c3d-studio-kpi">
            <HelpLabel help="Number of detected configurable mesh parts in the active 3D model.">
              Model parts
            </HelpLabel>
            <strong>{rules.length || "—"}</strong>
            <small>
              {rules.length === 1 ? "configurable part" : "configurable parts"}
            </small>
          </div>
          <div className="c3d-studio-kpi">
            <HelpLabel help="Triangle count is a key storefront performance signal. Lower geometry is generally safer on mobile devices.">
              Geometry
            </HelpLabel>
            <strong>
              {modelStats ? `${Math.round(modelStats.triangles / 1000)}k` : "—"}
            </strong>
            <small>triangles</small>
          </div>
          <div className="c3d-studio-kpi">
            <HelpLabel help="Current customer-facing price estimate: base price plus enabled part surcharges.">
              Estimate
            </HelpLabel>
            <strong>
              {new Intl.NumberFormat(undefined, {
                style: "currency",
                currency,
                maximumFractionDigits: 0,
              }).format(configuredTotal)}
            </strong>
            <small>current configuration</small>
          </div>
          <div className="c3d-studio-kpi">
            <HelpLabel help="A quick storefront-readiness signal based on model payload size and geometry budgets.">
              Model health
            </HelpLabel>
            <strong
              className={
                performanceState?.label === "Optimize" ? "is-warning" : ""
              }
            >
              {performanceState?.label ?? "Pending"}
            </strong>
            <small>
              {modelMegabytes !== null
                ? `${modelMegabytes.toFixed(1)} MB`
                : "Analyze model"}
            </small>
          </div>
        </div>

        <div className="c3d-studio-workbench">
          <aside className="c3d-studio-panel c3d-studio-left">
            <div className="c3d-panel-heading">
              <div>
                <span className="c3d-studio-eyebrow">Input</span>
                <h3>Model & setup</h3>
              </div>
              <span className="c3d-panel-count">01</span>
            </div>

            <div className="c3d-panel-section">
              <div className="c3d-field-label">
                <HelpLabel help="Upload a binary GLB. Configure3D preserves the source and analyzes meshes, materials, geometry, UVs, textures, and scene structure.">
                  3D source
                </HelpLabel>
              </div>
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
              <div className="c3d-file-row">
                <div>
                  <strong>
                    {localFile?.name ??
                      selected?.config?.modelFilename ??
                      (glbUrl(selected) ? "Shopify-hosted GLB" : "No model")}
                  </strong>
                  <span>
                    {modelMegabytes !== null
                      ? `${modelMegabytes.toFixed(2)} MB`
                      : "GLB / binary glTF"}
                  </span>
                </div>
                {performanceState && (
                  <span
                    className={`c3d-studio-status ${performanceState.label === "Optimize" ? "is-warning" : "is-good"}`}
                  >
                    {performanceState.label}
                  </span>
                )}
              </div>
              {modelStats && (
                <div className="c3d-model-metrics">
                  <span>{modelStats.meshes} meshes</span>
                  <span>{modelStats.materials} materials</span>
                  <span>{modelStats.triangles.toLocaleString()} tris</span>
                  <span>{modelStats.animations} anim</span>
                </div>
              )}
            </div>

            <div className="c3d-panel-section">
              <div className="c3d-panel-section-head">
                <div>
                  <div className="c3d-field-label">Sample models</div>
                  <div className="c3d-field-help">
                    Load a test asset without leaving the studio.
                  </div>
                </div>
              </div>
              <div className="c3d-demo-list">
                {DEMO_MODELS.map((demo) => (
                  <button
                    key={demo.id}
                    type="button"
                    className="c3d-demo-row"
                    onClick={() => loadDemoModel(demo)}
                    disabled={busy}
                  >
                    <span className="c3d-demo-icon">{demo.accent}</span>
                    <span>
                      <strong>{demo.name}</strong>
                      <small>{demo.tag}</small>
                    </span>
                    <span className="c3d-demo-arrow">→</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="c3d-panel-section">
              <div className="c3d-field-label">
                <HelpLabel help="These controls define the initial storefront viewing experience without changing the source GLB.">
                  Experience
                </HelpLabel>
              </div>
              <div className="c3d-toggle-list">
                <div className="c3d-toggle-row">
                  <span>
                    <strong>Explode view</strong>
                    <small>Separate assemblies for inspection</small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label="Explode view"
                    checked={features.explode}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setFeatures((current) => ({
                        ...current,
                        explode: checked,
                      }));
                    }}
                  />
                </div>
                <div className="c3d-toggle-row">
                  <span>
                    <strong>Live dimensions</strong>
                    <small>Show product measurements</small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label="Live dimensions"
                    checked={features.dimensions}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setFeatures((current) => ({
                        ...current,
                        dimensions: checked,
                      }));
                    }}
                  />
                </div>
                <div className="c3d-toggle-row">
                  <span>
                    <strong>Part hotspots</strong>
                    <small>Reveal focused part labels</small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label="Part hotspots"
                    checked={features.hotspots}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setFeatures((current) => ({
                        ...current,
                        hotspots: checked,
                      }));
                    }}
                  />
                </div>
              </div>
              <div className="c3d-two-fields">
                <s-select
                  label="Camera"
                  value={features.defaultCamera}
                  onChange={(event: any) => {
                    const value = event.currentTarget.value;
                    setFeatures((current) => ({
                      ...current,
                      defaultCamera: value,
                    }));
                  }}
                >
                  <s-option value="iso">Isometric</s-option>
                  <s-option value="front">Front</s-option>
                  <s-option value="side">Side</s-option>
                  <s-option value="top">Top</s-option>
                </s-select>
                <s-select
                  label="Unit"
                  value={features.dimensionUnit}
                  onChange={(event: any) => {
                    const value = event.currentTarget.value;
                    setFeatures((current) => ({
                      ...current,
                      dimensionUnit: value,
                    }));
                  }}
                >
                  <s-option value="mm">Millimetres</s-option>
                  <s-option value="cm">Centimetres</s-option>
                  <s-option value="m">Metres</s-option>
                  <s-option value="in">Inches</s-option>
                </s-select>
              </div>
              <div className="c3d-scale-field">
                <s-number-field
                  label={`Scale · 1 model unit = X ${features.dimensionUnit}`}
                  value={String(features.dimensionScale)}
                  min={0.0001}
                  step={0.1}
                  onInput={(event: any) => {
                    const value = Math.max(
                      Number(event.currentTarget.value) || 1,
                      0.0001,
                    );
                    setFeatures((current) => ({
                      ...current,
                      dimensionScale: value,
                    }));
                  }}
                />
              </div>
            </div>
          </aside>

          <section className="c3d-studio-stage-panel">
            <div className="c3d-stage-head">
              <div>
                <span className="c3d-studio-eyebrow">Live preview</span>
                <h3>{selectedSummary?.title ?? "Product preview"}</h3>
              </div>
              <div className="c3d-stage-head-meta">
                <span>
                  {rules.filter((rule) => rule.visible).length}/{rules.length}{" "}
                  visible
                </span>
                <span>{currency}</span>
              </div>
            </div>
            <div className="c3d-preview-frame c3d-preview-frame-console">
              {detailLoading ? (
                <StageSkeleton />
              ) : selected ? (
                <SectionErrorBoundary
                  resetKey={`${selected.id}:${localFile?.name ?? glbUrl(selected) ?? "empty"}`}
                  title="3D Studio renderer failed"
                >
                  <Suspense fallback={<StageSkeleton />}>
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
                </SectionErrorBoundary>
              ) : (
                <div className="c3d-preview-loading">
                  <s-paragraph>
                    {error
                      ? message
                      : "Choose a product to start the 3D studio."}
                  </s-paragraph>
                </div>
              )}
            </div>
            <div className="c3d-stage-footer">
              <div>
                <span>Customer price</span>
                <strong>
                  {new Intl.NumberFormat(undefined, {
                    style: "currency",
                    currency,
                  }).format(configuredTotal)}
                </strong>
              </div>
              <div className="c3d-stage-footer-status">
                <span
                  className={`c3d-studio-status ${error ? "is-danger" : busy ? "is-info" : "is-good"}`}
                >
                  {detailLoading
                    ? "Loading"
                    : busy
                      ? "Working"
                      : error
                        ? "Action required"
                        : "Draft ready"}
                </span>
                <small>{message}</small>
              </div>
            </div>
          </section>

          <aside className="c3d-studio-panel c3d-studio-right">
            <div className="c3d-panel-heading">
              <div>
                <span className="c3d-studio-eyebrow">Inspector</span>
                <h3>Configuration</h3>
              </div>
              <span className="c3d-panel-count">02</span>
            </div>

            <div className="c3d-panel-section c3d-pricing-block">
              <div className="c3d-pricing-topline">
                <div>
                  <HelpLabel help="The starting configured price before optional part surcharges. Shopify remains authoritative for the cart transform and final configured pricing.">
                    Base price
                  </HelpLabel>
                  <strong>{currency}</strong>
                </div>
                <span className="c3d-price-total">
                  {new Intl.NumberFormat(undefined, {
                    style: "currency",
                    currency,
                  }).format(configuredTotal)}
                </span>
              </div>
              <s-number-field
                label="Base product price"
                value={String(basePrice)}
                min={0}
                step={0.01}
                onInput={(event: any) =>
                  setBasePrice(Number(event.currentTarget.value) || 0)
                }
              />
            </div>

            <div className="c3d-panel-section c3d-parts-section">
              <div className="c3d-panel-section-head">
                <div>
                  <div className="c3d-field-label">
                    <HelpLabel help="Each detected mesh can be shown, hidden, recolored, priced, and linked to dependencies. Changes stay in the product configuration, not the original model.">
                      Parts
                    </HelpLabel>
                  </div>
                  <div className="c3d-field-help">
                    Configure visibility, material style, dependency, and price.
                  </div>
                </div>
                <div className="c3d-inline-actions">
                  <button
                    type="button"
                    onClick={undoRules}
                    disabled={!historyRef.current.length}
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={redoRules}
                    disabled={!futureRef.current.length}
                  >
                    Redo
                  </button>
                </div>
              </div>

              {rules.length ? (
                <div className="c3d-part-list">
                  {rules.map((rule, index) => (
                    <details
                      className="c3d-part-inspector"
                      key={rule.name}
                      open={index === 0}
                    >
                      <summary>
                        <span className="c3d-part-index">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="c3d-part-summary-copy">
                          <strong>{rule.name}</strong>
                          <small>
                            {rule.visible ? "Visible" : "Hidden"}
                            {rule.price
                              ? ` · +${currency} ${Number(rule.price).toFixed(0)}`
                              : ""}
                          </small>
                        </span>
                        <span
                          className={`c3d-admin-status-dot ${rule.visible ? "is-good" : "is-neutral"}`}
                        />
                      </summary>
                      <div className="c3d-part-body">
                        <div className="c3d-toggle-row is-compact">
                          <span>
                            <strong>Visible</strong>
                            <small>
                              Include this part in the configuration
                            </small>
                          </span>
                          <input
                            type="checkbox"
                            aria-label={`Toggle ${rule.name} visibility`}
                            checked={rule.visible}
                            onChange={(event) =>
                              updateRule(rule.name, {
                                visible: event.currentTarget.checked,
                              })
                            }
                          />
                        </div>
                        <div className="c3d-two-fields">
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
                        </div>
                        <div className="c3d-two-fields">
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
                        </div>
                        {rule.requires && !isRuleAvailable(rule) && (
                          <div className="c3d-inline-warning">
                            Requires {rule.requires} to be enabled.
                          </div>
                        )}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="c3d-empty-inspector">
                  <strong>No configurable parts</strong>
                  <span>
                    Upload a GLB or load a sample model to detect meshes.
                  </span>
                </div>
              )}
            </div>

            <div className="c3d-panel-section c3d-publish-block">
              <div className="c3d-publish-copy">
                <div>
                  <div className="c3d-field-label">Publish</div>
                  <div className="c3d-field-help">
                    Writes the model, configuration, and pricing data to
                    Shopify.
                  </div>
                </div>
                <span
                  className={`c3d-studio-status ${error ? "is-danger" : "is-good"}`}
                >
                  {error ? "Blocked" : "Ready"}
                </span>
              </div>
              <s-button
                variant="primary"
                disabled={busy || detailLoading || !selected}
                onClick={publish}
              >
                {busy ? "Publishing…" : "Publish configuration"}
              </s-button>
              <div className="c3d-capability-row">
                <span>Shopify Files</span>
                <span>Cart pricing</span>
                <span>App block</span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);

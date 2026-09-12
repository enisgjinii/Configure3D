import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import "./storefront.css";

THREE.Cache.enabled = true;

type FinishPreset = "original" | "matte" | "gloss" | "metal" | "glass";
type MeshConfig = {
  name: string;
  visible?: boolean;
  color?: string | null;
  price?: number;
  finish?: FinishPreset;
  requires?: string | null;
};
type StorefrontDecisionChoice = {
  id: string;
  label: string;
  priceDelta: number;
  priceAfter: number;
  consequences: string[];
};
type StorefrontDecisionAttribute = {
  id: string;
  label: string;
  choices: StorefrontDecisionChoice[];
};
type StorefrontDecisionLens = {
  baselinePrice: number;
  currency: string;
  attributes: StorefrontDecisionAttribute[];
};
type RuntimeScalar = string | number | boolean | null;
type CustomerChoiceConfig = {
  id: string;
  label: string;
  type:
    | "color"
    | "material"
    | "component"
    | "dropdown"
    | "buttons"
    | "image_swatches"
    | "text"
    | "number"
    | "checkbox";
  path: string;
  required?: boolean;
  defaultValue?: RuntimeScalar;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  choices?: Array<{
    id: string;
    label: string;
    value: RuntimeScalar;
    thumbnailUrl?: string | null;
  }>;
};
type RuntimePersonalizationLayer =
  | {
      id: string;
      type: "text";
      label: string;
      xMm: number;
      yMm: number;
      widthMm: number;
      heightMm: number;
      rotationDeg: number;
      opacity: number;
      zIndex: number;
      defaultText: string;
      fontFamily: string;
      fontSizeMm: number;
      color: string;
      align: "left" | "center" | "right";
    }
  | {
      id: string;
      type: "image";
      label: string;
      xMm: number;
      yMm: number;
      widthMm: number;
      heightMm: number;
      rotationDeg: number;
      opacity: number;
      zIndex: number;
      sourceUrl: string;
      fit: "contain" | "cover";
    }
  | {
      id: string;
      type: "customer_image";
      label: string;
      xMm: number;
      yMm: number;
      widthMm: number;
      heightMm: number;
      rotationDeg: number;
      opacity: number;
      zIndex: number;
      fit: "contain" | "cover";
      maxFileSizeBytes: number;
    };
type RuntimePersonalizationZone = {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  dpi: number;
  safeArea: {
    topMm: number;
    rightMm: number;
    bottomMm: number;
    leftMm: number;
  };
  backgroundColor?: string | null;
  layers: RuntimePersonalizationLayer[];
};
type RuntimeConfigurationState = {
  attributes: Record<string, RuntimeScalar>;
  components: Record<string, string | null>;
  materials: Record<string, string | null>;
  dimensions: Record<string, number>;
  visibility: Record<string, boolean>;
  quantities: Record<string, number>;
  personalization: Record<string, string>;
};
type RuntimePricingSnapshot = {
  currency: string;
  base: number;
  lineBase: number;
  extra: number;
  total: number;
};
type ProductConfig = {
  schemaVersion?: number;
  productName?: string;
  basePrice?: number;
  currency?: string;
  meshes?: MeshConfig[];
  modelFilename?: string | null;
  decisionLens?: StorefrontDecisionLens;
  customerChoices?: CustomerChoiceConfig[];
  componentTargets?: Record<string, string[]>;
  componentLabels?: Record<string, string>;
  personalization?: { zones: RuntimePersonalizationZone[] };
  features?: {
    explode?: boolean;
    dimensions?: boolean;
    hotspots?: boolean;
    dimensionUnit?: "mm" | "cm" | "m" | "in";
    dimensionScale?: number;
    defaultCamera?: "iso" | "front" | "side" | "top";
    ar?: {
      enabled?: boolean;
      placement?: "floor";
      scale?: number;
      iosUsdzUrl?: string | null;
    };
  };
};
type RuntimeXRHitTestSource = { cancel?: () => void };
type RuntimeXRHitResult = {
  getPose: (
    space: unknown,
  ) => { transform: { matrix: ArrayLike<number> } } | null;
};
type RuntimeXRFrame = {
  getHitTestResults: (source: RuntimeXRHitTestSource) => RuntimeXRHitResult[];
};
type RuntimeXRSession = EventTarget & {
  requestReferenceSpace: (type: "viewer" | "local") => Promise<unknown>;
  requestHitTestSource: (input: {
    space: unknown;
  }) => Promise<RuntimeXRHitTestSource | null>;
  end: () => Promise<void>;
};
type RuntimeXRSystem = {
  isSessionSupported: (mode: "immersive-ar") => Promise<boolean>;
  requestSession: (
    mode: "immersive-ar",
    options: Record<string, unknown>,
  ) => Promise<RuntimeXRSession>;
};

type SelectionState = {
  visible: boolean;
  color: string | null;
  price: number;
  finish: FinishPreset;
  requires: string | null;
};

type RuntimePerformanceSnapshot = {
  version: string;
  mountedAt: number;
  modelUrl: string;
  profile: "constrained" | "balanced" | "high";
  targetFps: number;
  pixelRatio: number;
  modelBytes: number | null;
  modelLoadMs: number | null;
  firstRenderMs: number | null;
  meshes: number;
  triangles: number;
  materials: number;
  webglContextLost: number;
};

function runtimeDeviceProfile() {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const cores = navigator.hardwareConcurrency || 4;
  const memory =
    (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  const slowNetwork =
    connection?.saveData === true ||
    connection?.effectiveType === "slow-2g" ||
    connection?.effectiveType === "2g";
  if (coarse || cores <= 4 || memory <= 4 || slowNetwork) {
    return {
      profile: "constrained" as const,
      maxDpr: 1.1,
      fps: 30,
      shadows: false,
      antialias: false,
    };
  }
  if (cores <= 8 || memory <= 8) {
    return {
      profile: "balanced" as const,
      maxDpr: 1.35,
      fps: 45,
      shadows: true,
      antialias: true,
    };
  }
  return {
    profile: "high" as const,
    maxDpr: 1.6,
    fps: 60,
    shadows: true,
    antialias: true,
  };
}

function publishRuntimePerformance(
  host: HTMLElement,
  snapshot: RuntimePerformanceSnapshot,
) {
  host.dataset.configure3dPerformance = JSON.stringify(snapshot);
  (window as any).Configure3DPerformance ??= {};
  (window as any).Configure3DPerformance[
    host.dataset.variantId || snapshot.modelUrl || "default"
  ] = snapshot;
  window.dispatchEvent(
    new CustomEvent("configure3d:performance", { detail: snapshot }),
  );
}

const runtimeStyleReady = (() => {
  const currentScript = document.currentScript as HTMLScriptElement | null;
  const cssHref = currentScript?.src
    ? currentScript.src.replace(/\.js(?:\?.*)?$/, ".css")
    : "https://configure3d.vercel.app/runtime/configure3d-runtime.v1.5.7.css";
  const existing = document.querySelector<HTMLLinkElement>(
    "link[data-configure3d-runtime-css]",
  );
  if (existing) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = cssHref;
    link.dataset.configure3dRuntimeCss = "1";
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
    window.setTimeout(resolve, 2000);
  });
})();

const swatches = [
  "#111111",
  "#ffffff",
  "#646464",
  "#c44536",
  "#1d4ed8",
  "#15803d",
  "#d97706",
];

function money(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(value);
}

function safeBase64Encode(value: unknown) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(value))));
}
function safeBase64Decode(value: string) {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(value))));
  } catch {
    return null;
  }
}

async function appProxyConfigurationRequest(payload: Record<string, unknown>) {
  const response = await fetch("/apps/configure3d/configurations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    credentials: "same-origin",
  });
  const body = (await response.json()) as {
    ok?: boolean;
    error?: string;
    publicId?: string;
    configuration?: { state?: unknown; selection?: unknown };
  };
  if (!response.ok || !body.ok)
    throw new Error(body.error || "Configuration request failed.");
  return body;
}

async function mount(host: HTMLElement) {
  if (host.dataset.configure3dMounted === "1") return;
  host.dataset.configure3dMounted = "1";
  const variantId = Number(host.dataset.variantId || 0);
  const shopDomain = host.dataset.shopDomain || "";
  const shopifyProductId = host.dataset.shopifyProductId || "";
  const modelUrl = host.dataset.modelUrl || "";
  const title = host.dataset.productTitle || "Product";
  const productPrice = Number(host.dataset.productPrice || 0) / 100;
  const configNode = host.querySelector<HTMLScriptElement>(
    'script[type="application/json"]',
  );
  let config: ProductConfig = {};
  try {
    config = configNode?.textContent ? JSON.parse(configNode.textContent) : {};
  } catch {
    config = {};
  }
  const currency = config.currency || host.dataset.currency || "USD";
  const basePrice = Number.isFinite(config.basePrice)
    ? Number(config.basePrice)
    : productPrice;
  const storageKey = `configure3d:${variantId || title}`;
  const telemetrySessionKey = "configure3d:analytics-session";
  let telemetrySessionId = "";
  try {
    telemetrySessionId = sessionStorage.getItem(telemetrySessionKey) || "";
    if (!telemetrySessionId) {
      telemetrySessionId =
        crypto.randomUUID?.() ??
        `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(telemetrySessionKey, telemetrySessionId);
    }
  } catch {
    telemetrySessionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  const sentTelemetry = new Set<string>();
  const connectionInfo = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  const viewportWidth = Math.max(window.innerWidth || 0, screen.width || 0);
  const telemetryContext = {
    deviceClass:
      viewportWidth < 768
        ? "mobile"
        : viewportWidth < 1180
          ? "tablet"
          : "desktop",
    dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    connection: connectionInfo?.effectiveType ?? "unknown",
    saveData: connectionInfo?.saveData === true,
  };
  const telemetry = (eventType: string, metadata?: Record<string, unknown>) => {
    if (!shopDomain || !shopifyProductId || sentTelemetry.has(eventType))
      return;
    sentTelemetry.add(eventType);
    void fetch("https://configure3d.vercel.app/api/runtime-events", {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({
        shop: shopDomain,
        productId: shopifyProductId,
        eventType,
        sessionId: telemetrySessionId,
        metadata: { ...telemetryContext, ...(metadata ?? {}) },
      }),
      keepalive: true,
      mode: "cors",
      credentials: "omit",
    }).catch(() => {});
  };
  const features = {
    explode: config.features?.explode !== false,
    dimensions: config.features?.dimensions !== false,
    hotspots: config.features?.hotspots !== false,
    dimensionUnit: config.features?.dimensionUnit ?? "m",
    dimensionScale: Number(config.features?.dimensionScale ?? 1) || 1,
    defaultCamera: config.features?.defaultCamera ?? "iso",
    ar: {
      enabled: config.features?.ar?.enabled === true,
      placement: "floor" as const,
      scale: Math.min(
        100,
        Math.max(0.01, Number(config.features?.ar?.scale ?? 1) || 1),
      ),
      iosUsdzUrl: config.features?.ar?.iosUsdzUrl ?? null,
    },
  };

  telemetry("runtime_loaded", { runtimeVersion: "1.5.7" });

  host.innerHTML = `<div class="c3d">
    <div class="c3d-view-shell" data-shell>
      <div class="c3d-toolbar">
        <div class="c3d-toolbar-group"><button class="c3d-tool" data-auto type="button">↻ Auto</button><button class="c3d-tool" data-reset type="button">Reset</button>${features.explode ? '<button class="c3d-tool" data-explode type="button">Explode</button>' : ""}</div>
        <div class="c3d-toolbar-group camera-group"><button class="c3d-tool" data-camera="front" type="button">Front</button><button class="c3d-tool" data-camera="side" type="button">Side</button><button class="c3d-tool" data-camera="top" type="button">Top</button><button class="c3d-tool" data-camera="iso" type="button">Iso</button></div>
        <div class="c3d-toolbar-group">${features.ar.enabled ? '<button class="c3d-tool c3d-ar-tool" data-ar type="button" hidden>View in your space</button>' : ""}<button class="c3d-tool" data-snapshot type="button">⌁ PNG</button><button class="c3d-tool" data-fullscreen type="button">⛶</button></div>
      </div>
      <div class="c3d-view" data-view><div class="c3d-view-overlay" data-loading><span class="c3d-spinner"></span>Loading 3D…</div><div class="c3d-view-stats" data-stats></div>${features.dimensions ? '<div class="c3d-dimensions" data-dimensions></div>' : ""}${features.hotspots ? '<div class="c3d-hotspot" data-hotspot></div>' : ""}<div class="c3d-ar-overlay" data-ar-overlay hidden><span data-ar-instruction>Move your phone to find the floor, then tap to place.</span><button type="button" data-ar-exit>Exit AR</button></div></div>
      <div class="c3d-animation" data-animation><div class="c3d-animation-label"><strong>Animation</strong><span data-animation-name></span></div><div class="c3d-toolbar-group"><button class="c3d-tool" data-animation-prev type="button">←</button><button class="c3d-tool" data-animation-toggle type="button">Pause</button><button class="c3d-tool" data-animation-next type="button">→</button></div></div>
    </div>
    <div class="c3d-panel">
      <div class="c3d-panel-head"><div><h3>${title}</h3><div class="c3d-muted">Interactive 3D configuration</div></div><span class="c3d-badge">LIVE 3D</span></div>
      <div class="c3d-native-variants" data-variants></div>
      <div class="c3d-customer-choices" data-customer-choices hidden></div>
      <div class="c3d-personalization-runtime" data-personalization hidden></div>
      <div class="c3d-live-effects" data-live-effects hidden></div>
      <div class="c3d-options" data-options></div>
      <div class="c3d-decision-lens" data-decision hidden>
        <button class="c3d-decision-toggle" data-decision-toggle type="button" aria-expanded="false">
          <span><strong>See what each choice changes</strong><small>Price and required parts before you choose</small></span><span class="c3d-decision-toggle-icon">+</span>
        </button>
        <div class="c3d-decision-body" data-decision-body hidden></div>
      </div>
      <div class="c3d-total"><span>Configured total</span><span data-total></span></div>
      <div class="c3d-actions"><button class="c3d-button" data-add type="button">Add configuration to cart</button><button class="c3d-button secondary" data-share type="button" title="Copy shareable configuration link">↗</button></div>
      <div class="c3d-status" data-status></div>
      <div class="c3d-foot"><span>Powered by Configure3D</span><span data-saved>Autosave on</span></div>
    </div>
  </div>`;

  const shell = host.querySelector<HTMLElement>("[data-shell]")!;
  const view = host.querySelector<HTMLElement>("[data-view]")!;
  const customerChoicesEl = host.querySelector<HTMLElement>(
    "[data-customer-choices]",
  )!;
  const personalizationEl = host.querySelector<HTMLElement>(
    "[data-personalization]",
  )!;
  const liveEffectsEl = host.querySelector<HTMLElement>("[data-live-effects]")!;
  const options = host.querySelector<HTMLElement>("[data-options]")!;
  const decisionEl = host.querySelector<HTMLElement>("[data-decision]")!;
  const decisionToggle = host.querySelector<HTMLButtonElement>(
    "[data-decision-toggle]",
  )!;
  const decisionBody = host.querySelector<HTMLElement>("[data-decision-body]")!;
  const variantsEl = host.querySelector<HTMLElement>("[data-variants]")!;
  const totalEl = host.querySelector<HTMLElement>("[data-total]")!;
  const addButton = host.querySelector<HTMLButtonElement>("[data-add]")!;
  const shareButton = host.querySelector<HTMLButtonElement>("[data-share]")!;
  const status = host.querySelector<HTMLElement>("[data-status]")!;
  const loading = host.querySelector<HTMLElement>("[data-loading]")!;
  const statsEl = host.querySelector<HTMLElement>("[data-stats]")!;
  const autoButton = host.querySelector<HTMLButtonElement>("[data-auto]")!;
  const explodeButton = host.querySelector<HTMLButtonElement>("[data-explode]");
  const dimensionsEl = host.querySelector<HTMLElement>("[data-dimensions]");
  const hotspotEl = host.querySelector<HTMLElement>("[data-hotspot]");
  const arButton = host.querySelector<HTMLButtonElement>("[data-ar]");
  const arOverlay = host.querySelector<HTMLElement>("[data-ar-overlay]")!;
  const arInstruction = host.querySelector<HTMLElement>(
    "[data-ar-instruction]",
  )!;
  const arExitButton = host.querySelector<HTMLButtonElement>("[data-ar-exit]")!;
  const animationBar = host.querySelector<HTMLElement>("[data-animation]")!;
  const animationName = host.querySelector<HTMLElement>(
    "[data-animation-name]",
  )!;
  const animationToggle = host.querySelector<HTMLButtonElement>(
    "[data-animation-toggle]",
  )!;
  if (!variantId) {
    addButton.textContent = "Demo mode · no checkout";
    addButton.disabled = true;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf5f5f3);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const runtimeProfile = runtimeDeviceProfile();
  const renderer = new THREE.WebGLRenderer({
    antialias: runtimeProfile.antialias,
    alpha: features.ar.enabled,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  const effectivePixelRatio = Math.min(devicePixelRatio, runtimeProfile.maxDpr);
  renderer.setPixelRatio(effectivePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = runtimeProfile.shadows;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;
  view.insertBefore(renderer.domElement, loading);
  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    perfSnapshot.webglContextLost += 1;
    publishRuntimePerformance(host, perfSnapshot);
    loading.style.display = "flex";
    loading.innerHTML = "3D graphics paused. Restoring…";
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    loading.style.display = "none";
    renderer.render(scene, camera);
  });
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.autoRotateSpeed = 1.2;
  controls.autoRotate = false;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x69727a, 2.3));
  const light = new THREE.DirectionalLight(0xffffff, 3.4);
  light.position.set(4, 7, 5);
  light.castShadow = true;
  scene.add(light);
  const fill = new THREE.DirectionalLight(0xcfe1ff, 1.2);
  fill.position.set(-4, 3, -4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffe4c2, 0.9);
  rim.position.set(0, 5, -5);
  scene.add(rim);
  const root = new THREE.Group();
  scene.add(root);
  const arReticle = new THREE.Mesh(
    new THREE.RingGeometry(0.075, 0.1, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x1f8a4c, depthTest: false }),
  );
  arReticle.matrixAutoUpdate = false;
  arReticle.visible = false;
  arReticle.renderOrder = 1000;
  scene.add(arReticle);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let loadedMeshes: THREE.Mesh[] = [];
  const meshMap = new Map<string, THREE.Mesh>();
  const explodeMeta = new Map<
    string,
    { original: THREE.Vector3; direction: THREE.Vector3 }
  >();
  const selected = new Map<string, SelectionState>();
  const ruleMap = new Map<string, MeshConfig>();
  let bounds: { center: THREE.Vector3; radius: number } | null = null;
  const animationRuntime: { mixer: THREE.AnimationMixer | null } = {
    mixer: null,
  };
  let actions: THREE.AnimationAction[] = [];
  let clips: THREE.AnimationClip[] = [];
  let activeAnimation = 0;
  let animationPlaying = true;
  let exploded = false;
  let hotspotMesh: THREE.Mesh | null = null;
  let modelReady = false;
  let arActive = false;
  let arSession: RuntimeXRSession | null = null;
  let arCapability: "webxr" | "quicklook" | "unavailable" = "unavailable";
  let arHitTestSource: { cancel?: () => void } | null = null;
  let arReferenceSpace: unknown = null;
  let arPlaced = false;
  const arOriginalTransform = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(1, 1, 1),
  };
  const clock = new THREE.Clock();
  const mountedAt = performance.now();
  const perfSnapshot: RuntimePerformanceSnapshot = {
    version: "1.5.7",
    mountedAt,
    modelUrl,
    profile: runtimeProfile.profile,
    targetFps: runtimeProfile.fps,
    pixelRatio: effectivePixelRatio,
    modelBytes: null,
    modelLoadMs: null,
    firstRenderMs: null,
    meshes: 0,
    triangles: 0,
    materials: 0,
    webglContextLost: 0,
  };

  publishRuntimePerformance(host, perfSnapshot);

  const query = new URLSearchParams(location.search);
  const queryState = query.get("c3d");
  const savedPublicId = query.get("c3d_saved");
  let persistedSharedState: any = null;
  if (savedPublicId && shopDomain && shopifyProductId) {
    try {
      const loaded = await appProxyConfigurationRequest({
        intent: "load",
        publicId: savedPublicId,
        productId: shopifyProductId,
      });
      persistedSharedState = loaded.configuration ?? null;
    } catch {
      // A missing/expired server share falls back to the local or legacy URL state.
    }
  }
  const legacySharedState = queryState ? safeBase64Decode(queryState) : null;
  const sharedState = persistedSharedState ?? legacySharedState;
  let savedState: any = null;
  try {
    savedState = JSON.parse(localStorage.getItem(storageKey) || "null");
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
  const restoreState = sharedState?.selection || savedState?.selection || null;
  const restoredRuntimeState = sharedState?.state || savedState?.state || null;
  const runtimeState: RuntimeConfigurationState = {
    attributes:
      restoredRuntimeState?.attributes &&
      typeof restoredRuntimeState.attributes === "object"
        ? { ...restoredRuntimeState.attributes }
        : {},
    components: {},
    materials: {},
    dimensions: {},
    visibility: {},
    quantities: {},
    personalization:
      restoredRuntimeState?.personalization &&
      typeof restoredRuntimeState.personalization === "object"
        ? { ...restoredRuntimeState.personalization }
        : {},
  };
  let canonicalPricing: RuntimePricingSnapshot | null = null;
  let pricingRequestSerial = 0;
  let pricingTimer = 0;
  const ruleVisibilityOverrides = new Set<string>();

  function setCamera(direction: THREE.Vector3) {
    if (!bounds) return;
    const d =
      (Math.max(bounds.radius, 0.001) /
        Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) *
      1.12;
    camera.position
      .copy(bounds.center)
      .add(direction.normalize().multiplyScalar(d));
    camera.near = Math.max(d / 100, 0.0001);
    camera.far = d * 100;
    camera.updateProjectionMatrix();
    controls.target.copy(bounds.center);
    controls.update();
  }
  function cameraPreset(name: string) {
    if (name === "front") setCamera(new THREE.Vector3(0, 0.08, 1));
    else if (name === "side") setCamera(new THREE.Vector3(1, 0.08, 0));
    else if (name === "top") setCamera(new THREE.Vector3(0.001, 1, 0.001));
    else setCamera(new THREE.Vector3(1, 0.72, 1));
  }
  function fit() {
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const s = box.getBoundingSphere(new THREE.Sphere());
    const size = box.getSize(new THREE.Vector3());
    bounds = { center: s.center.clone(), radius: Math.max(s.radius, 0.001) };
    if (dimensionsEl)
      dimensionsEl.textContent = `${(size.x * features.dimensionScale).toFixed(1)} × ${(size.y * features.dimensionScale).toFixed(1)} × ${(size.z * features.dimensionScale).toFixed(1)} ${features.dimensionUnit}`;
    root.updateMatrixWorld(true);
    explodeMeta.clear();
    loadedMeshes.forEach((mesh) => {
      const center = new THREE.Box3()
        .setFromObject(mesh)
        .getCenter(new THREE.Vector3());
      const direction = center.sub(s.center);
      if (direction.lengthSq() < 1e-8) direction.set(1, 0.25, 0);
      direction.normalize();
      const q = new THREE.Quaternion();
      mesh.parent?.getWorldQuaternion(q);
      direction.applyQuaternion(q.invert()).normalize();
      explodeMeta.set(mesh.name, {
        original: mesh.position.clone(),
        direction,
      });
    });
    applyExplode();
    cameraPreset(features.defaultCamera);
  }
  function runtimeXrSystem() {
    return (
      navigator as Navigator & {
        xr?: RuntimeXRSystem;
      }
    ).xr;
  }

  function isIosArDevice() {
    return (
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function refreshArButton() {
    if (!arButton || !features.ar.enabled) return;
    arButton.hidden = false;
    if (!modelUrl) {
      arButton.disabled = true;
      arButton.textContent = "AR needs a 3D model";
      arButton.title = "Publish a GLB model before enabling AR.";
      return;
    }
    if (arCapability === "webxr") {
      arButton.disabled = !modelReady || arActive;
      arButton.textContent = arActive ? "AR active" : "View in your space";
      arButton.title =
        "Place the current configured product on a detected floor.";
      return;
    }
    if (arCapability === "quicklook") {
      arButton.disabled = false;
      arButton.textContent = "View in AR";
      arButton.title =
        "Open the merchant-provided USDZ model in Apple Quick Look.";
      return;
    }
    arButton.disabled = true;
    arButton.textContent = "AR unavailable";
    arButton.title =
      "This device/browser does not support WebXR AR and no compatible Apple Quick Look fallback is available.";
  }

  async function detectArCapability() {
    if (!arButton || !features.ar.enabled) return;
    arButton.hidden = false;
    arButton.disabled = true;
    arButton.textContent = "Checking AR…";
    const xr = runtimeXrSystem();
    if (xr) {
      try {
        if (await xr.isSessionSupported("immersive-ar")) {
          arCapability = "webxr";
          refreshArButton();
          return;
        }
      } catch {
        // Continue to native platform fallback detection.
      }
    }
    if (isIosArDevice() && features.ar.iosUsdzUrl) {
      arCapability = "quicklook";
    } else {
      arCapability = "unavailable";
    }
    refreshArButton();
  }

  function launchQuickLook() {
    const usdzUrl = features.ar.iosUsdzUrl;
    if (!usdzUrl) return;
    const anchor = document.createElement("a");
    anchor.rel = "ar";
    anchor.href = usdzUrl;
    anchor.style.position = "fixed";
    anchor.style.left = "-9999px";
    anchor.style.width = "1px";
    anchor.style.height = "1px";
    const image = document.createElement("img");
    image.alt = "Open AR preview";
    anchor.append(image);
    document.body.append(anchor);
    anchor.click();
    setTimeout(() => anchor.remove(), 1000);
    telemetry("ar_started", { mode: "quicklook" });
  }

  async function startWebXrAr() {
    if (arActive || !modelReady) return;
    const xr = runtimeXrSystem();
    if (!xr) throw new Error("WebXR AR is unavailable on this device.");
    arButton?.setAttribute("disabled", "");
    status.classList.remove("c3d-error");
    status.textContent = "Starting AR…";

    arOriginalTransform.position.copy(root.position);
    arOriginalTransform.quaternion.copy(root.quaternion);
    arOriginalTransform.scale.copy(root.scale);
    const previousExploded = exploded;
    if (exploded) {
      exploded = false;
      applyExplode();
      explodeButton?.classList.remove("active");
    }
    const placementBox = new THREE.Box3().setFromObject(root);
    const placementCenter = placementBox.getCenter(new THREE.Vector3());
    const placementBottom = placementBox.min.y;
    const previousBackground = scene.background;
    const previousAutoRotate = controls.autoRotate;

    try {
      const session = await xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay", "local-floor"],
        domOverlay: { root: document.body },
      });
      arSession = session;
      arActive = true;
      arPlaced = false;
      arOverlay.hidden = false;
      arInstruction.textContent =
        "Move your phone to find the floor, then tap to place.";
      controls.autoRotate = false;
      controls.enabled = false;
      running = false;
      cancelAnimationFrame(frame);
      scene.background = null;
      renderer.xr.enabled = true;
      await renderer.xr.setSession(
        session as Parameters<typeof renderer.xr.setSession>[0],
      );
      const viewerSpace = await session.requestReferenceSpace("viewer");
      arReferenceSpace = await session.requestReferenceSpace("local");
      arHitTestSource = await session.requestHitTestSource({
        space: viewerSpace,
      });
      root.visible = false;
      arReticle.visible = false;
      telemetry("ar_started", { mode: "webxr" });

      const onSelect = () => {
        if (!arReticle.visible) return;
        const placement = new THREE.Vector3().setFromMatrixPosition(
          arReticle.matrix,
        );
        root.scale
          .copy(arOriginalTransform.scale)
          .multiplyScalar(features.ar.scale);
        root.quaternion.copy(arOriginalTransform.quaternion);
        root.position.set(
          placement.x - placementCenter.x * features.ar.scale,
          placement.y - placementBottom * features.ar.scale,
          placement.z - placementCenter.z * features.ar.scale,
        );
        root.visible = true;
        arPlaced = true;
        arInstruction.textContent =
          "Placed · tap another surface to reposition.";
        telemetry("ar_placed", { mode: "webxr" });
      };

      const onEnd = () => {
        session.removeEventListener("select", onSelect);
        session.removeEventListener("end", onEnd);
        arHitTestSource?.cancel?.();
        arHitTestSource = null;
        arReferenceSpace = null;
        arReticle.visible = false;
        renderer.setAnimationLoop(null);
        renderer.xr.enabled = false;
        root.position.copy(arOriginalTransform.position);
        root.quaternion.copy(arOriginalTransform.quaternion);
        root.scale.copy(arOriginalTransform.scale);
        root.visible = true;
        exploded = previousExploded;
        applyExplode();
        explodeButton?.classList.toggle("active", exploded);
        scene.background = previousBackground;
        controls.enabled = true;
        controls.autoRotate = previousAutoRotate;
        arOverlay.hidden = true;
        arSession = null;
        arActive = false;
        arPlaced = false;
        refreshArButton();
        telemetry("ar_ended", { mode: "webxr" });
        syncLoop();
      };

      session.addEventListener("select", onSelect);
      session.addEventListener("end", onEnd);
      renderer.setAnimationLoop((_time, frameValue) => {
        const frameLike = frameValue as unknown as RuntimeXRFrame | null;
        if (frameLike && arHitTestSource && arReferenceSpace) {
          const results = frameLike.getHitTestResults(arHitTestSource);
          const pose = results[0]?.getPose(arReferenceSpace);
          if (pose) {
            arReticle.matrix.fromArray(pose.transform.matrix);
            arReticle.visible = true;
            if (!arPlaced) {
              arInstruction.textContent = "Surface found · tap to place.";
            }
          } else {
            arReticle.visible = false;
            if (!arPlaced) {
              arInstruction.textContent =
                "Move your phone slowly to find a floor surface.";
            }
          }
        }
        const delta = Math.min(clock.getDelta(), 0.05);
        animationRuntime.mixer?.update(delta);
        renderer.render(scene, camera);
      });
      status.textContent = "AR session active.";
      refreshArButton();
    } catch (error) {
      arActive = false;
      arSession = null;
      arReticle.visible = false;
      root.position.copy(arOriginalTransform.position);
      root.quaternion.copy(arOriginalTransform.quaternion);
      root.scale.copy(arOriginalTransform.scale);
      root.visible = true;
      exploded = previousExploded;
      applyExplode();
      explodeButton?.classList.toggle("active", exploded);
      scene.background = previousBackground;
      controls.enabled = true;
      controls.autoRotate = previousAutoRotate;
      renderer.setAnimationLoop(null);
      renderer.xr.enabled = false;
      arOverlay.hidden = true;
      refreshArButton();
      const message =
        error instanceof Error ? error.message : "Could not start AR.";
      status.classList.add("c3d-error");
      status.textContent = message;
      telemetry("runtime_error", { stage: "ar_start" });
      syncLoop();
    }
  }

  function focusMesh(mesh: THREE.Mesh) {
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;
    const s = box.getBoundingSphere(new THREE.Sphere());
    const d =
      (Math.max(s.radius, 0.15) /
        Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) *
      1.65;
    camera.position
      .copy(s.center)
      .add(new THREE.Vector3(1, 0.45, 1).normalize().multiplyScalar(d));
    controls.target.copy(s.center);
    controls.update();
    highlightOption(mesh.name);
    hotspotMesh = mesh;
    if (hotspotEl) {
      hotspotEl.textContent = mesh.name;
      hotspotEl.classList.add("visible");
    }
  }
  function highlightOption(name: string) {
    options
      .querySelectorAll(".c3d-option")
      .forEach((x) =>
        x.classList.toggle(
          "selected",
          (x as HTMLElement).dataset.mesh === name,
        ),
      );
    const row = options.querySelector<HTMLElement>(
      `[data-mesh="${CSS.escape(name)}"]`,
    );
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function legacyPricingSnapshot(): RuntimePricingSnapshot {
    const extras = [...selected.entries()].reduce((sum, [name, state]) => {
      const rule = ruleMap.get(name);
      const available =
        !rule?.requires || Boolean(selected.get(rule.requires)?.visible);
      return sum + (state.visible && available ? state.price : 0);
    }, 0);
    return {
      currency,
      base: basePrice,
      lineBase: basePrice,
      extra: extras,
      total: basePrice + extras,
    };
  }

  function persist() {
    const payload = {
      version: 2,
      model: modelUrl || "demo",
      state: runtimeState,
      selection: Object.fromEntries(selected),
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Storage can be unavailable in private or restricted browser contexts.
    }
  }

  function updateTotal() {
    const pricing = canonicalPricing ?? legacyPricingSnapshot();
    totalEl.textContent = money(pricing.total, pricing.currency || currency);
    totalEl.classList.toggle("c3d-price-confirmed", Boolean(canonicalPricing));
    persist();
  }

  function componentMeshRefs(target: string) {
    const mapped = config.componentTargets?.[target];
    return mapped?.length ? mapped : [target];
  }

  function applyCanonicalEffects(effects: {
    visible?: Record<string, boolean>;
    enabled?: Record<string, boolean>;
    required?: string[];
  }) {
    for (const meshName of ruleVisibilityOverrides) {
      const mesh = meshMap.get(meshName);
      const state = selected.get(meshName);
      if (mesh && state) mesh.visible = state.visible;
    }
    ruleVisibilityOverrides.clear();
    syncDependencies();

    customerChoicesEl
      .querySelectorAll<
        HTMLInputElement | HTMLButtonElement | HTMLSelectElement
      >("input,button,select")
      .forEach((control) => {
        control.disabled = false;
      });

    for (const [target, visible] of Object.entries(effects.visible ?? {})) {
      for (const meshName of componentMeshRefs(target)) {
        const mesh = meshMap.get(meshName);
        if (!mesh) continue;
        mesh.visible = visible;
        ruleVisibilityOverrides.add(meshName);
      }
    }

    for (const [target, enabled] of Object.entries(effects.enabled ?? {})) {
      if (enabled) continue;
      const selectors = [
        `[data-attribute-id="${CSS.escape(target)}"]`,
        `[data-attribute-path="${CSS.escape(target)}"]`,
      ];
      customerChoicesEl
        .querySelectorAll<HTMLElement>(selectors.join(","))
        .forEach((group) =>
          group
            .querySelectorAll<
              HTMLInputElement | HTMLButtonElement | HTMLSelectElement
            >("input,button,select")
            .forEach((control) => {
              control.disabled = true;
            }),
        );
    }

    const messages: string[] = [];
    for (const target of effects.required ?? []) {
      messages.push(`Requires ${config.componentLabels?.[target] ?? target}`);
    }
    for (const [target, visible] of Object.entries(effects.visible ?? {})) {
      messages.push(
        `${config.componentLabels?.[target] ?? target} is ${visible ? "shown" : "hidden"}`,
      );
    }
    liveEffectsEl.replaceChildren();
    if (!messages.length) {
      liveEffectsEl.hidden = true;
      return;
    }
    liveEffectsEl.hidden = false;
    const titleEl = document.createElement("strong");
    titleEl.textContent = "This selection changes the product";
    liveEffectsEl.append(titleEl);
    [...new Set(messages)].slice(0, 6).forEach((message) => {
      const row = document.createElement("span");
      row.textContent = message;
      liveEffectsEl.append(row);
    });
  }

  async function requestRuntimeEvaluation() {
    if (!shopDomain || !shopifyProductId) return;
    const serial = ++pricingRequestSerial;
    try {
      const response = await fetch(
        "https://configure3d.vercel.app/api/runtime-price",
        {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({
            shop: shopDomain,
            productId: shopifyProductId,
            state: runtimeState,
          }),
          mode: "cors",
          credentials: "omit",
        },
      );
      if (!response.ok || serial !== pricingRequestSerial) return;
      const payload = (await response.json()) as {
        ok?: boolean;
        pricing?: RuntimePricingSnapshot;
        effects?: {
          visible?: Record<string, boolean>;
          enabled?: Record<string, boolean>;
          required?: string[];
        };
      };
      if (!payload.ok || !payload.pricing || serial !== pricingRequestSerial)
        return;
      canonicalPricing = payload.pricing;
      applyCanonicalEffects(payload.effects ?? {});
      updateTotal();
    } catch {
      // Shopify Functions still validate price authoritatively in cart.
    }
  }

  function scheduleRuntimeEvaluation(delay = 140) {
    pricingRequestSerial += 1;
    canonicalPricing = null;
    updateTotal();
    if (!shopDomain || !shopifyProductId) return;
    window.clearTimeout(pricingTimer);
    pricingTimer = window.setTimeout(() => {
      void requestRuntimeEvaluation();
    }, delay);
  }

  function missingRequiredChoices() {
    return (config.customerChoices ?? []).filter((choice) => {
      if (!choice.required) return false;
      const key = choice.path.replace(/^attributes\./, "");
      const value = runtimeState.attributes[key];
      return value === undefined || value === null || value === "";
    });
  }

  function setMeshColor(mesh: THREE.Mesh, color: string) {
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(
      (m) => {
        const x = m as THREE.MeshStandardMaterial;
        if (x?.color) x.color.set(color);
      },
    );
  }
  function applyFinish(mesh: THREE.Mesh, preset: FinishPreset = "original") {
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(
      (material) => {
        const m = material as THREE.MeshPhysicalMaterial;
        if (!m) return;
        if ((m.userData as any).c3dBasePbr == null)
          (m.userData as any).c3dBasePbr = {
            roughness: m.roughness,
            metalness: m.metalness,
            transparent: m.transparent,
            opacity: m.opacity,
            transmission: "transmission" in m ? m.transmission : 0,
            clearcoat: "clearcoat" in m ? m.clearcoat : 0,
          };
        const base = (m.userData as any).c3dBasePbr;
        m.roughness = base.roughness;
        m.metalness = base.metalness;
        m.transparent = base.transparent;
        m.opacity = base.opacity;
        if ("transmission" in m) m.transmission = base.transmission;
        if ("clearcoat" in m) m.clearcoat = base.clearcoat;
        if (preset === "matte") {
          m.roughness = 0.88;
          m.metalness = Math.min(m.metalness, 0.08);
        }
        if (preset === "gloss") {
          m.roughness = 0.12;
          if ("clearcoat" in m) m.clearcoat = 0.75;
        }
        if (preset === "metal") {
          m.roughness = 0.22;
          m.metalness = 0.92;
        }
        if (preset === "glass") {
          m.roughness = 0.08;
          m.metalness = 0;
          m.transparent = true;
          m.opacity = 0.58;
          if ("transmission" in m) m.transmission = 0.72;
        }
        m.needsUpdate = true;
      },
    );
  }
  function applyExplode() {
    if (!bounds) return;
    const distance = Math.max(bounds.radius, 0.001) * 0.42;
    explodeMeta.forEach((meta, name) => {
      const mesh = meshMap.get(name);
      if (!mesh) return;
      mesh.position.copy(meta.original);
      if (exploded) mesh.position.addScaledVector(meta.direction, distance);
    });
  }
  function cloneMaterials(mesh: THREE.Mesh) {
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((x) => x.clone())
      : mesh.material?.clone();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  async function appProxyArtworkRequest(payload: Record<string, unknown>) {
    const response = await fetch("/apps/configure3d/artwork", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    });
    const body = (await response.json()) as {
      ok?: boolean;
      error?: string;
      uploadToken?: string;
      target?: {
        url: string;
        parameters: Array<{ name: string; value: string }>;
      };
      layerId?: string;
      fileId?: string;
      url?: string;
      width?: number | null;
      height?: number | null;
    };
    if (!response.ok || !body.ok) {
      throw new Error(body.error || "Artwork upload failed.");
    }
    return body;
  }

  async function uploadCustomerArtwork(input: {
    file: File;
    layer: Extract<RuntimePersonalizationLayer, { type: "customer_image" }>;
    preview: HTMLImageElement;
    placeholder: HTMLElement;
    statusEl: HTMLElement;
    fileInput: HTMLInputElement;
  }) {
    const { file, layer, preview, placeholder, statusEl, fileInput } = input;
    const supported = ["image/png", "image/jpeg", "image/webp"];
    if (!supported.includes(file.type)) {
      throw new Error("Choose a PNG, JPG, or WebP image.");
    }
    if (file.size <= 0 || file.size > layer.maxFileSizeBytes) {
      throw new Error(
        `Artwork must be ${Math.round(layer.maxFileSizeBytes / 1024 / 1024)} MB or smaller.`,
      );
    }
    if (!shopDomain || !shopifyProductId) {
      throw new Error(
        "Customer artwork upload is available on the Shopify storefront.",
      );
    }
    fileInput.disabled = true;
    statusEl.classList.remove("is-error", "is-success");
    statusEl.textContent = "Preparing secure upload…";
    try {
      const prepared = await appProxyArtworkRequest({
        intent: "prepare",
        productId: shopifyProductId,
        layerId: layer.id,
        mimeType: file.type,
        size: file.size,
      });
      if (!prepared.uploadToken || !prepared.target?.url) {
        throw new Error("Shopify returned no artwork upload target.");
      }
      const uploadBody = new FormData();
      for (const parameter of prepared.target.parameters ?? []) {
        uploadBody.append(parameter.name, parameter.value);
      }
      uploadBody.append("file", file, file.name);
      statusEl.textContent = "Uploading directly to Shopify…";
      const upload = await fetch(prepared.target.url, {
        method: "POST",
        body: uploadBody,
      });
      if (!upload.ok) {
        throw new Error(`Artwork upload failed (${upload.status}).`);
      }
      statusEl.textContent = "Processing artwork…";
      const finalized = await appProxyArtworkRequest({
        intent: "finalize",
        uploadToken: prepared.uploadToken,
      });
      if (!finalized.url) throw new Error("Shopify returned no artwork URL.");
      runtimeState.personalization[layer.id] = finalized.url;
      preview.src = finalized.url;
      preview.hidden = false;
      placeholder.hidden = true;
      persist();
      telemetry("first_interaction");
      telemetry("customer_choice_changed", {
        attribute: layer.label,
        type: "personalization_artwork",
      });
      statusEl.classList.add("is-success");
      statusEl.textContent = "Artwork uploaded to Shopify ✓";
    } catch (error) {
      statusEl.classList.add("is-error");
      statusEl.textContent =
        error instanceof Error ? error.message : "Artwork upload failed.";
      throw error;
    } finally {
      fileInput.disabled = false;
    }
  }

  function buildPersonalizationUi() {
    const zones = (config.personalization?.zones ?? []).filter(
      (zone) => zone.layers?.length,
    );
    personalizationEl.replaceChildren();
    if (!zones.length) {
      personalizationEl.hidden = true;
      return;
    }
    personalizationEl.hidden = false;
    const head = document.createElement("div");
    head.className = "c3d-personalization-runtime-head";
    const headCopy = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = "Personalize it";
    const sub = document.createElement("small");
    sub.textContent =
      "Preview custom text and approved artwork before adding to cart.";
    headCopy.append(title, sub);
    const badge = document.createElement("span");
    badge.className = "c3d-personalization-runtime-badge";
    badge.textContent = "PRINT READY";
    head.append(headCopy, badge);
    personalizationEl.append(head);

    zones.forEach((zone) => {
      const section = document.createElement("section");
      section.className = "c3d-personalization-runtime-zone";
      const zoneHead = document.createElement("div");
      zoneHead.className = "c3d-personalization-runtime-zone-head";
      const zoneName = document.createElement("strong");
      zoneName.textContent = zone.name;
      const dimensions = document.createElement("small");
      dimensions.textContent = `${zone.widthMm} × ${zone.heightMm} mm · ${zone.dpi} DPI`;
      zoneHead.append(zoneName, dimensions);
      section.append(zoneHead);

      const workspace = document.createElement("div");
      workspace.className = "c3d-personalization-runtime-workspace";
      const stage = document.createElement("div");
      stage.className = "c3d-personalization-runtime-stage";
      stage.style.aspectRatio = `${zone.widthMm} / ${zone.heightMm}`;
      stage.style.background = zone.backgroundColor || "#f7f7f5";
      const safe = document.createElement("div");
      safe.className = "c3d-personalization-runtime-safe";
      const safeWidth = Math.max(
        0,
        zone.widthMm - zone.safeArea.leftMm - zone.safeArea.rightMm,
      );
      const safeHeight = Math.max(
        0,
        zone.heightMm - zone.safeArea.topMm - zone.safeArea.bottomMm,
      );
      safe.style.left = `${(zone.safeArea.leftMm / zone.widthMm) * 100}%`;
      safe.style.top = `${(zone.safeArea.topMm / zone.heightMm) * 100}%`;
      safe.style.width = `${(safeWidth / zone.widthMm) * 100}%`;
      safe.style.height = `${(safeHeight / zone.heightMm) * 100}%`;
      stage.append(safe);

      const controls = document.createElement("div");
      controls.className = "c3d-personalization-runtime-controls";
      [...zone.layers]
        .sort((a, b) => a.zIndex - b.zIndex)
        .forEach((layer) => {
          const layerEl = document.createElement("div");
          layerEl.className = `c3d-personalization-runtime-layer is-${layer.type}`;
          layerEl.style.left = `${(layer.xMm / zone.widthMm) * 100}%`;
          layerEl.style.top = `${(layer.yMm / zone.heightMm) * 100}%`;
          layerEl.style.width = `${(layer.widthMm / zone.widthMm) * 100}%`;
          layerEl.style.height = `${(layer.heightMm / zone.heightMm) * 100}%`;
          layerEl.style.opacity = String(layer.opacity);
          layerEl.style.zIndex = String(layer.zIndex + 10);
          layerEl.style.transform = `rotate(${layer.rotationDeg}deg)`;
          if (layer.type === "image") {
            const image = document.createElement("img");
            image.src = layer.sourceUrl;
            image.alt = layer.label;
            image.loading = "lazy";
            image.style.objectFit = layer.fit;
            layerEl.append(image);
          } else if (layer.type === "customer_image") {
            const savedUrl = runtimeState.personalization[layer.id] || "";
            const image = document.createElement("img");
            image.alt = layer.label;
            image.loading = "lazy";
            image.style.objectFit = layer.fit;
            image.hidden = !savedUrl;
            if (savedUrl) image.src = savedUrl;
            const placeholder = document.createElement("span");
            placeholder.className =
              "c3d-personalization-runtime-upload-placeholder";
            placeholder.textContent = "Your artwork";
            placeholder.hidden = Boolean(savedUrl);
            layerEl.append(image, placeholder);

            const label = document.createElement("label");
            label.className = "c3d-personalization-runtime-upload";
            const labelText = document.createElement("span");
            labelText.textContent = layer.label;
            const input = document.createElement("input");
            input.type = "file";
            input.accept = "image/png,image/jpeg,image/webp";
            const helper = document.createElement("small");
            helper.textContent = `PNG, JPG or WebP · max ${Math.round(layer.maxFileSizeBytes / 1024 / 1024)} MB`;
            const uploadStatus = document.createElement("small");
            uploadStatus.className =
              "c3d-personalization-runtime-upload-status";
            uploadStatus.textContent = savedUrl
              ? "Artwork restored from this configuration."
              : "File uploads directly to Shopify.";
            input.addEventListener("change", () => {
              const file = input.files?.[0];
              if (!file) return;
              void uploadCustomerArtwork({
                file,
                layer,
                preview: image,
                placeholder,
                statusEl: uploadStatus,
                fileInput: input,
              }).catch(() => {});
            });
            label.append(labelText, input, helper, uploadStatus);
            controls.append(label);
          } else {
            const key = layer.id;
            if (!(key in runtimeState.personalization)) {
              runtimeState.personalization[key] = layer.defaultText;
            }
            const previewText = document.createElement("span");
            previewText.textContent =
              runtimeState.personalization[key] || layer.defaultText;
            previewText.style.color = layer.color;
            previewText.style.fontFamily = layer.fontFamily;
            previewText.style.textAlign = layer.align;
            previewText.style.fontSize = `${Math.max(9, Math.min(34, (layer.fontSizeMm / zone.heightMm) * 300))}px`;
            layerEl.append(previewText);

            const label = document.createElement("label");
            const labelText = document.createElement("span");
            labelText.textContent = layer.label;
            const input = document.createElement("input");
            input.type = "text";
            input.maxLength = 500;
            input.value =
              runtimeState.personalization[key] || layer.defaultText;
            input.placeholder = layer.defaultText || layer.label;
            input.addEventListener("input", () => {
              runtimeState.personalization[key] = input.value;
              previewText.textContent = input.value || layer.defaultText;
              persist();
              telemetry("first_interaction");
              telemetry("customer_choice_changed", {
                attribute: layer.label,
                type: "personalization_text",
              });
            });
            label.append(labelText, input);
            controls.append(label);
          }
          stage.append(layerEl);
        });
      workspace.append(stage, controls);
      section.append(workspace);
      personalizationEl.append(section);
    });
    persist();
  }

  function customerChoiceStateKey(choice: CustomerChoiceConfig) {
    return choice.path.replace(/^attributes\./, "");
  }

  function setCustomerChoice(
    choice: CustomerChoiceConfig,
    value: RuntimeScalar,
    delay = 80,
  ) {
    runtimeState.attributes[customerChoiceStateKey(choice)] = value;
    telemetry("first_interaction");
    telemetry("customer_choice_changed", {
      attribute: choice.label,
      type: choice.type,
    });
    scheduleRuntimeEvaluation(delay);
  }

  function buildCustomerChoicesUi() {
    customerChoicesEl.replaceChildren();
    const choices = (config.customerChoices ?? []).filter((choice) => {
      if (["text", "number", "checkbox"].includes(choice.type)) return true;
      return Boolean(choice.choices?.length);
    });
    if (!choices.length) {
      customerChoicesEl.hidden = true;
      return;
    }
    customerChoicesEl.hidden = false;
    const heading = document.createElement("div");
    heading.className = "c3d-customer-choices-head";
    const headingTitle = document.createElement("strong");
    headingTitle.textContent = "Your choices";
    const headingCopy = document.createElement("small");
    headingCopy.textContent =
      "Choose what works for you — price updates automatically.";
    heading.append(headingTitle, headingCopy);
    customerChoicesEl.append(heading);

    choices.forEach((choice) => {
      const key = customerChoiceStateKey(choice);
      if (!Object.prototype.hasOwnProperty.call(runtimeState.attributes, key)) {
        if (choice.defaultValue !== undefined) {
          runtimeState.attributes[key] = choice.defaultValue;
        } else if (choice.required && choice.choices?.length) {
          runtimeState.attributes[key] = choice.choices[0].value;
        } else if (choice.type === "checkbox") {
          runtimeState.attributes[key] = false;
        }
      }
      const currentValue = runtimeState.attributes[key];
      const group = document.createElement("section");
      group.className = "c3d-customer-choice";
      group.dataset.attributeId = choice.id;
      group.dataset.attributePath = choice.path;

      const groupHead = document.createElement("div");
      groupHead.className = "c3d-customer-choice-head";
      const label = document.createElement("strong");
      label.textContent = choice.label;
      groupHead.append(label);
      if (choice.required) {
        const required = document.createElement("span");
        required.textContent = "Required";
        groupHead.append(required);
      }
      group.append(groupHead);

      if (choice.type === "checkbox") {
        const toggle = document.createElement("label");
        toggle.className = "c3d-customer-toggle";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = currentValue === true;
        const text = document.createElement("span");
        text.textContent = input.checked ? "Yes" : "No";
        input.onchange = () => {
          text.textContent = input.checked ? "Yes" : "No";
          setCustomerChoice(choice, input.checked);
        };
        toggle.append(input, text);
        group.append(toggle);
      } else if (choice.type === "text") {
        const input = document.createElement("input");
        input.className = "c3d-customer-input";
        input.type = "text";
        input.maxLength = 500;
        input.placeholder = `Enter ${choice.label.toLowerCase()}`;
        input.value = typeof currentValue === "string" ? currentValue : "";
        input.oninput = () => setCustomerChoice(choice, input.value, 280);
        group.append(input);
      } else if (choice.type === "number") {
        const wrap = document.createElement("div");
        wrap.className = "c3d-customer-number";
        const input = document.createElement("input");
        input.className = "c3d-customer-input";
        input.type = "number";
        if (choice.min !== undefined) input.min = String(choice.min);
        if (choice.max !== undefined) input.max = String(choice.max);
        if (choice.step !== undefined) input.step = String(choice.step);
        if (typeof currentValue === "number")
          input.value = String(currentValue);
        input.oninput = () => {
          if (input.value === "") {
            delete runtimeState.attributes[key];
            scheduleRuntimeEvaluation(180);
            return;
          }
          const value = Number(input.value);
          if (Number.isFinite(value)) setCustomerChoice(choice, value, 180);
        };
        wrap.append(input);
        if (choice.unit) {
          const unit = document.createElement("span");
          unit.textContent = choice.unit;
          wrap.append(unit);
        }
        group.append(wrap);
      } else if (
        choice.type === "dropdown" ||
        (choice.choices?.length ?? 0) > 8
      ) {
        const select = document.createElement("select");
        select.className = "c3d-customer-select";
        if (!choice.required && currentValue === undefined) {
          const placeholder = document.createElement("option");
          placeholder.value = "";
          placeholder.textContent = "Choose…";
          select.append(placeholder);
        }
        (choice.choices ?? []).forEach((item) => {
          const option = document.createElement("option");
          option.value = String(item.value ?? "");
          option.textContent = item.label;
          option.selected = String(item.value) === String(currentValue);
          select.append(option);
        });
        select.onchange = () => {
          const item = choice.choices?.find(
            (candidate) => String(candidate.value ?? "") === select.value,
          );
          if (item) setCustomerChoice(choice, item.value);
        };
        group.append(select);
      } else {
        const buttons = document.createElement("div");
        buttons.className = "c3d-customer-choice-buttons";
        (choice.choices ?? []).forEach((item) => {
          const button = document.createElement("button");
          button.type = "button";
          button.classList.toggle(
            "active",
            String(item.value) === String(currentValue),
          );
          button.textContent = item.label;
          button.onclick = () => {
            buttons
              .querySelectorAll("button")
              .forEach((candidate) =>
                candidate.classList.toggle("active", candidate === button),
              );
            setCustomerChoice(choice, item.value);
          };
          buttons.append(button);
        });
        group.append(buttons);
      }
      customerChoicesEl.append(group);
    });
    persist();
  }

  function renderDecisionChoice(
    attribute: StorefrontDecisionAttribute,
    choice: StorefrontDecisionChoice,
    preview: HTMLElement,
    buttons: HTMLElement,
  ) {
    preview.replaceChildren();
    buttons
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((button) =>
        button.classList.toggle(
          "active",
          button.dataset.choiceId === choice.id,
        ),
      );

    const head = document.createElement("div");
    head.className = "c3d-decision-preview-head";
    const copy = document.createElement("span");
    const kicker = document.createElement("small");
    kicker.textContent = `If you choose ${choice.label}`;
    const titleEl = document.createElement("strong");
    titleEl.textContent = attribute.label;
    copy.append(kicker, titleEl);

    const price = document.createElement("span");
    price.className = `c3d-decision-price${
      choice.priceDelta > 0 ? " is-up" : choice.priceDelta < 0 ? " is-down" : ""
    }`;
    price.textContent =
      choice.priceDelta === 0
        ? "Price stays the same"
        : choice.priceDelta > 0
          ? `Adds ${money(choice.priceDelta, config.decisionLens?.currency || currency)}`
          : `Saves ${money(Math.abs(choice.priceDelta), config.decisionLens?.currency || currency)}`;
    head.append(copy, price);
    preview.append(head);

    const result = document.createElement("div");
    result.className = "c3d-decision-result";
    const resultLabel = document.createElement("span");
    resultLabel.textContent = "Resulting price";
    const resultValue = document.createElement("strong");
    resultValue.textContent = money(
      choice.priceAfter,
      config.decisionLens?.currency || currency,
    );
    result.append(resultLabel, resultValue);
    preview.append(result);

    const consequences = document.createElement("div");
    consequences.className = "c3d-decision-consequences";
    if (choice.consequences.length) {
      choice.consequences.forEach((item) => {
        const row = document.createElement("span");
        row.textContent = item;
        consequences.append(row);
      });
    } else {
      const row = document.createElement("span");
      row.textContent = "No extra parts or visibility changes.";
      consequences.append(row);
    }
    preview.append(consequences);

    const note = document.createElement("small");
    note.className = "c3d-decision-note";
    note.textContent =
      "Calculated from this product’s rules before you make the choice.";
    preview.append(note);
    telemetry("first_interaction");
    telemetry("decision_lens_choice_previewed", {
      attribute: attribute.label,
      priceDirection:
        choice.priceDelta > 0 ? "up" : choice.priceDelta < 0 ? "down" : "same",
      consequenceCount: choice.consequences.length,
    });
  }

  function buildDecisionLensUi() {
    const lens = config.decisionLens;
    const attributes = lens?.attributes?.filter(
      (attribute) => attribute.choices?.length,
    );
    if (!lens || !attributes?.length) {
      decisionEl.hidden = true;
      return;
    }

    decisionEl.hidden = false;
    decisionBody.replaceChildren();
    attributes.forEach((attribute) => {
      const group = document.createElement("section");
      group.className = "c3d-decision-group";

      const groupHead = document.createElement("div");
      groupHead.className = "c3d-decision-group-head";
      const label = document.createElement("strong");
      label.textContent = attribute.label;
      const helper = document.createElement("small");
      helper.textContent = "Preview the impact before choosing";
      groupHead.append(label, helper);

      const choiceButtons = document.createElement("div");
      choiceButtons.className = "c3d-decision-choice-buttons";
      const preview = document.createElement("div");
      preview.className = "c3d-decision-preview";
      const empty = document.createElement("span");
      empty.className = "c3d-decision-empty";
      empty.textContent = "Tap a choice to see what changes.";
      preview.append(empty);

      attribute.choices.forEach((choice) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.choiceId = choice.id;
        const choiceLabel = document.createElement("span");
        choiceLabel.textContent = choice.label;
        const delta = document.createElement("small");
        delta.textContent =
          choice.priceDelta === 0
            ? "No price change"
            : `${choice.priceDelta > 0 ? "+" : "−"}${money(
                Math.abs(choice.priceDelta),
                lens.currency,
              )}`;
        button.append(choiceLabel, delta);
        button.onclick = () =>
          renderDecisionChoice(attribute, choice, preview, choiceButtons);
        choiceButtons.append(button);
      });

      group.append(groupHead, choiceButtons, preview);
      decisionBody.append(group);
    });

    decisionToggle.onclick = () => {
      const open = decisionBody.hidden;
      decisionBody.hidden = !open;
      decisionToggle.setAttribute("aria-expanded", String(open));
      decisionToggle.classList.toggle("active", open);
      const icon = decisionToggle.querySelector<HTMLElement>(
        ".c3d-decision-toggle-icon",
      );
      if (icon) icon.textContent = open ? "−" : "+";
      if (open) telemetry("decision_lens_opened");
    };
  }

  function buildOptions() {
    options.innerHTML = "";
    selected.clear();
    const rules =
      config.meshes ||
      loadedMeshes.map((m) => ({
        name: m.name,
        visible: m.visible,
        color: null,
        price: 0,
        finish: "original" as FinishPreset,
        requires: null,
      }));
    ruleMap.clear();
    rules.forEach((rule) => ruleMap.set(rule.name, rule));
    rules.forEach((rule, index) => {
      const mesh =
        meshMap.get(rule.name) ||
        loadedMeshes.find((m) => m.name === rule.name);
      const restored = restoreState?.[rule.name];
      const state: SelectionState = {
        visible: restored?.visible ?? rule.visible !== false,
        color: restored?.color ?? rule.color ?? null,
        price: Number(rule.price) || 0,
        finish: (restored?.finish ?? rule.finish ?? "original") as FinishPreset,
        requires: rule.requires ?? null,
      };
      selected.set(rule.name, state);
      runtimeState.visibility[rule.name] = state.visible;
      runtimeState.materials[rule.name] = state.finish;
      if (mesh) {
        mesh.visible = state.visible;
        if (state.color) setMeshColor(mesh, state.color);
        applyFinish(mesh, state.finish);
      }
      const row = document.createElement("div");
      row.className = "c3d-option";
      row.dataset.mesh = rule.name;
      const top = document.createElement("div");
      top.className = "c3d-option-top";
      const left = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = state.visible;
      const name = document.createElement("span");
      name.className = "c3d-option-name";
      name.textContent = rule.name || `Option ${index + 1}`;
      left.append(check, name);
      const focus = document.createElement("button");
      focus.type = "button";
      focus.className = "c3d-focus";
      focus.textContent = "Focus";
      if (mesh) focus.onclick = () => focusMesh(mesh);
      top.append(left, focus);
      row.append(top);
      const controlsRow = document.createElement("div");
      controlsRow.className = "c3d-option-controls";
      if (mesh) {
        const group = document.createElement("div");
        group.style.display = "flex";
        group.style.alignItems = "center";
        group.style.gap = "7px";
        const color = document.createElement("input");
        color.type = "color";
        color.className = "c3d-color";
        color.value = state.color || "#808080";
        color.addEventListener("input", () => {
          state.color = color.value;
          setMeshColor(mesh, color.value);
          persist();
        });
        const swatchWrap = document.createElement("div");
        swatchWrap.className = "c3d-swatches";
        swatches.slice(0, 4).forEach((hex) => {
          const sw = document.createElement("button");
          sw.type = "button";
          sw.className = "c3d-swatch";
          sw.style.background = hex;
          sw.title = hex;
          sw.onclick = () => {
            state.color = hex;
            color.value = hex;
            setMeshColor(mesh, hex);
            persist();
          };
          swatchWrap.append(sw);
        });
        group.append(color, swatchWrap);
        controlsRow.append(group);
      }
      const finish = document.createElement("select");
      finish.className = "c3d-finish";
      [
        ["original", "Original"],
        ["matte", "Matte"],
        ["gloss", "Gloss"],
        ["metal", "Metal"],
        ["glass", "Glass"],
      ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        finish.append(option);
      });
      finish.value = state.finish;
      finish.addEventListener("change", () => {
        state.finish = finish.value as FinishPreset;
        runtimeState.materials[rule.name] = state.finish;
        if (mesh) applyFinish(mesh, state.finish);
        scheduleRuntimeEvaluation();
      });
      controlsRow.append(finish);
      const price = document.createElement("span");
      price.className = "c3d-price";
      price.textContent = state.price
        ? `+${money(state.price, currency)}`
        : "Included";
      controlsRow.append(price);
      row.append(controlsRow);
      if (rule.requires) {
        const dep = document.createElement("div");
        dep.className = "c3d-dependency";
        dep.textContent = `Requires ${rule.requires}`;
        row.append(dep);
      }
      check.addEventListener("change", () => {
        state.visible = check.checked;
        syncDependencies();
        scheduleRuntimeEvaluation();
      });
      options.appendChild(row);
    });
    syncDependencies();
    scheduleRuntimeEvaluation(0);
  }
  function syncDependencies() {
    ruleMap.forEach((rule, name) => {
      const state = selected.get(name);
      if (!state) return;
      const available =
        !rule.requires || Boolean(selected.get(rule.requires)?.visible);
      const mesh = meshMap.get(name);
      const row = options.querySelector<HTMLElement>(
        `[data-mesh="${CSS.escape(name)}"]`,
      );
      const checkbox = row?.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      row?.classList.toggle("locked", !available);
      if (checkbox) {
        checkbox.disabled = !available;
        checkbox.checked = state.visible;
      }
      const effectiveVisible = state.visible && available;
      runtimeState.visibility[name] = effectiveVisible;
      if (mesh && !ruleVisibilityOverrides.has(name)) {
        mesh.visible = effectiveVisible;
      }
    });
  }
  function updateStats() {
    let tris = 0;
    const materials = new Set<THREE.Material>();
    loadedMeshes.forEach((mesh) => {
      const g = mesh.geometry as THREE.BufferGeometry;
      tris += g.index
        ? g.index.count / 3
        : (g.attributes.position?.count || 0) / 3;
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(
        (m) => m && materials.add(m),
      );
    });
    statsEl.innerHTML = `<span>${loadedMeshes.length} meshes</span><span>${Math.round(tris).toLocaleString()} tris</span><span>${materials.size} materials</span>${clips.length ? `<span>${clips.length} animations</span>` : ""}`;
    perfSnapshot.meshes = loadedMeshes.length;
    perfSnapshot.triangles = Math.round(tris);
    perfSnapshot.materials = materials.size;
    publishRuntimePerformance(host, perfSnapshot);
  }
  function setupAnimations(
    model: THREE.Object3D,
    gltfClips: THREE.AnimationClip[],
  ) {
    clips = gltfClips;
    actions = [];
    if (!clips.length) {
      animationBar.classList.remove("visible");
      return;
    }
    animationRuntime.mixer = new THREE.AnimationMixer(model);
    actions = clips.map((clip) => animationRuntime.mixer!.clipAction(clip));
    activeAnimation = 0;
    actions[0].play();
    animationName.textContent = clips[0].name || "Animation 1";
    animationBar.classList.add("visible");
  }
  function selectAnimation(index: number) {
    if (!actions.length) return;
    activeAnimation = (index + actions.length) % actions.length;
    actions.forEach((a, i) => {
      if (i === activeAnimation) a.reset().fadeIn(0.2).play();
      else a.fadeOut(0.2);
    });
    animationName.textContent =
      clips[activeAnimation]?.name || `Animation ${activeAnimation + 1}`;
    animationPlaying = true;
    animationToggle.textContent = "Pause";
  }

  buildCustomerChoicesUi();
  buildPersonalizationUi();
  buildDecisionLensUi();
  void detectArCapability();

  if (modelUrl) {
    const modelLoadStartedAt = performance.now();
    performance.mark?.("configure3d:model-load-start");
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
      modelUrl,
      (gltf) => {
        perfSnapshot.modelLoadMs = performance.now() - modelLoadStartedAt;
        performance.mark?.("configure3d:model-loaded");
        root.add(gltf.scene);
        loadedMeshes = [];
        meshMap.clear();
        let meshIndex = 0;
        const used = new Set<string>();
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            (m.userData as any).configure3dOriginalMaterial = m.material;
            cloneMaterials(m);
            meshIndex++;
            let n = m.name?.trim() || `Mesh_${meshIndex}`;
            if (used.has(n)) n = `${n}_${meshIndex}`;
            used.add(n);
            m.name = n;
            loadedMeshes.push(m);
            meshMap.set(n, m);
          }
        });
        const variantExt = (gltf.userData as any)?.gltfExtensions
          ?.KHR_materials_variants;
        const variantNames = Array.isArray(variantExt?.variants)
          ? variantExt.variants.map(
              (v: any, i: number) => v?.name || `Variant ${i + 1}`,
            )
          : [];
        if (variantNames.length) {
          variantsEl.innerHTML = "<span>Material style</span><div></div>";
          const buttons = variantsEl.querySelector("div")!;
          variantNames.forEach((variantName: string, variantIndex: number) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = variantName;
            button.onclick = async () => {
              const pending: Promise<void>[] = [];
              gltf.scene.traverse((o) => {
                const mesh = o as THREE.Mesh;
                if (!mesh.isMesh) return;
                const def = (mesh.userData as any)?.gltfExtensions
                  ?.KHR_materials_variants;
                const mapping = def?.mappings?.find((entry: any) =>
                  entry?.variants?.includes(variantIndex),
                );
                if (mapping) {
                  pending.push(
                    Promise.resolve(
                      (gltf.parser as any).getDependency(
                        "material",
                        mapping.material,
                      ),
                    ).then((material: THREE.Material) => {
                      mesh.material = material.clone();
                    }),
                  );
                } else {
                  const original = (mesh.userData as any)
                    .configure3dOriginalMaterial;
                  if (original)
                    mesh.material = Array.isArray(original)
                      ? original.map((material: THREE.Material) =>
                          material.clone(),
                        )
                      : original.clone();
                }
              });
              await Promise.all(pending);
              buttons
                .querySelectorAll("button")
                .forEach((x) => x.classList.toggle("active", x === button));
            };
            buttons.append(button);
          });
          variantsEl.classList.add("visible");
        }
        setupAnimations(gltf.scene, gltf.animations);
        fit();
        modelReady = true;
        refreshArButton();
        buildOptions();
        updateStats();
        loading.style.display = "none";
        requestAnimationFrame(() => {
          renderer.render(scene, camera);
          perfSnapshot.firstRenderMs = performance.now() - mountedAt;
          performance.mark?.("configure3d:first-render");
          publishRuntimePerformance(host, perfSnapshot);
          telemetry("model_loaded", {
            modelLoadMs: perfSnapshot.modelLoadMs,
            firstRenderMs: perfSnapshot.firstRenderMs,
            modelBytes: perfSnapshot.modelBytes,
            triangles: perfSnapshot.triangles,
            profile: perfSnapshot.profile,
          });
        });
      },
      (event) => {
        if (event.lengthComputable && event.total > 0) {
          perfSnapshot.modelBytes = event.total;
          const percent = Math.min(
            99,
            Math.round((event.loaded / event.total) * 100),
          );
          loading.innerHTML = `<span class="c3d-spinner"></span>Loading 3D… ${percent}%`;
        } else if (event.loaded > 0) {
          perfSnapshot.modelBytes = Math.max(
            perfSnapshot.modelBytes ?? 0,
            event.loaded,
          );
        }
      },
      () => {
        modelReady = false;
        refreshArButton();
        loading.innerHTML = "Could not load the 3D model.";
        loading.classList.add("c3d-error");
        telemetry("runtime_error", { stage: "model_load" });
        buildOptions();
      },
    );
  } else {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 1.8, 2),
      new THREE.MeshPhysicalMaterial({
        color: 0x555555,
        roughness: 0.35,
        clearcoat: 0.4,
      }),
    );
    box.name = "Product";
    root.add(box);
    loadedMeshes = [box];
    meshMap.set(box.name, box);
    fit();
    modelReady = false;
    refreshArButton();
    buildOptions();
    updateStats();
    loading.style.display = "none";
    status.textContent = "Add a GLB URL in the app block settings.";
  }

  autoButton.onclick = () => {
    controls.autoRotate = reducedMotion ? false : !controls.autoRotate;
    autoButton.classList.toggle("active", controls.autoRotate);
    if (reducedMotion)
      status.textContent =
        "Auto rotate is disabled by your reduced-motion preference.";
  };
  host.querySelector<HTMLButtonElement>("[data-reset]")!.onclick = () =>
    cameraPreset("iso");
  if (explodeButton)
    explodeButton.onclick = () => {
      exploded = !exploded;
      explodeButton.classList.toggle("active", exploded);
      applyExplode();
    };
  host
    .querySelectorAll<HTMLButtonElement>("[data-camera]")
    .forEach(
      (button) =>
        (button.onclick = () => cameraPreset(button.dataset.camera || "iso")),
    );
  if (arButton) {
    arButton.onclick = () => {
      if (arCapability === "quicklook") {
        launchQuickLook();
        return;
      }
      if (arCapability === "webxr") {
        void startWebXrAr();
      }
    };
  }
  arExitButton.onclick = () => {
    void arSession?.end().catch(() => {});
  };
  host.querySelector<HTMLButtonElement>("[data-fullscreen]")!.onclick =
    async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await shell.requestFullscreen();
    };
  host.querySelector<HTMLButtonElement>("[data-snapshot]")!.onclick = () => {
    renderer.render(scene, camera);
    renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "configure3d"}.png`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  };
  host.querySelector<HTMLButtonElement>("[data-animation-prev]")!.onclick =
    () => selectAnimation(activeAnimation - 1);
  host.querySelector<HTMLButtonElement>("[data-animation-next]")!.onclick =
    () => selectAnimation(activeAnimation + 1);
  animationToggle.onclick = () => {
    animationPlaying = !animationPlaying;
    const a = actions[activeAnimation];
    if (a) a.paused = !animationPlaying;
    animationToggle.textContent = animationPlaying ? "Pause" : "Play";
  };

  renderer.domElement.addEventListener("pointerup", (event) => {
    if (arActive) return;
    telemetry("first_interaction");
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(
      loadedMeshes.filter((m) => m.visible),
      false,
    )[0];
    if (hit?.object) focusMesh(hit.object as THREE.Mesh);
  });

  shareButton.onclick = async () => {
    const payload = {
      version: 2,
      state: runtimeState,
      selection: Object.fromEntries(selected),
    };
    const url = new URL(location.href);
    let persisted = false;
    status.classList.remove("c3d-error");
    status.textContent = "Creating share link…";
    if (shopDomain && shopifyProductId) {
      try {
        const saved = await appProxyConfigurationRequest({
          intent: "save",
          productId: shopifyProductId,
          state: runtimeState,
          selection: Object.fromEntries(selected),
        });
        if (saved.publicId) {
          url.searchParams.set("c3d_saved", saved.publicId);
          url.searchParams.delete("c3d");
          persisted = true;
        }
      } catch {
        // Keep sharing available with the legacy encoded URL if persistence is unavailable.
      }
    }
    if (!persisted) {
      url.searchParams.set("c3d", safeBase64Encode(payload));
      url.searchParams.delete("c3d_saved");
    }
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${title} configuration`,
          url: url.toString(),
        });
      } else {
        await navigator.clipboard.writeText(url.toString());
      }
      status.textContent = persisted
        ? "Saved configuration link ready."
        : "Shareable configuration link copied.";
      telemetry("configuration_shared", { persisted });
    } catch {
      try {
        await navigator.clipboard.writeText(url.toString());
        status.textContent = persisted
          ? "Saved configuration link copied."
          : "Shareable configuration link copied.";
        telemetry("configuration_shared", { persisted });
      } catch {
        status.textContent = "Could not copy the share link.";
        status.classList.add("c3d-error");
      }
    }
  };

  addButton.addEventListener("click", async () => {
    const missing = missingRequiredChoices();
    if (missing.length) {
      status.classList.add("c3d-error");
      status.textContent = `Choose ${missing.map((choice) => choice.label).join(", ")} before adding to cart.`;
      const first = customerChoicesEl.querySelector<HTMLElement>(
        `[data-attribute-id="${CSS.escape(missing[0].id)}"]`,
      );
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!variantId) {
      status.textContent = "No Shopify variant is available.";
      status.classList.add("c3d-error");
      return;
    }
    addButton.disabled = true;
    status.classList.remove("c3d-error");
    status.textContent = "Adding configuration…";
    await requestRuntimeEvaluation();
    const pricing = canonicalPricing ?? legacyPricingSnapshot();
    const payload = {
      version: 4,
      model: modelUrl || "demo",
      state: runtimeState,
      selection: Object.fromEntries(selected),
    };
    try {
      const response = await fetch("/cart/add.js", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          items: [
            {
              id: variantId,
              quantity: 1,
              properties: {
                _Configure3D: JSON.stringify(payload),
                _Configure3DBase: pricing.lineBase.toFixed(2),
                _Configure3DExtra: pricing.extra.toFixed(2),
                _Configure3DTotal: pricing.total.toFixed(2),
              },
            },
          ],
        }),
      });
      if (!response.ok) throw new Error("Cart request failed");
      status.textContent = "Configuration added to cart.";
      telemetry("add_to_cart", {
        total: pricing.total,
        currency: pricing.currency || currency,
      });
    } catch {
      status.textContent = "Could not add this configuration to cart.";
      status.classList.add("c3d-error");
    } finally {
      addButton.disabled = false;
    }
  });

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(view.clientWidth, 1),
      h = Math.max(view.clientHeight, 1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!arActive) renderer.render(scene, camera);
  });
  resizeObserver.observe(view);
  let frame = 0;
  let running = false;
  let inViewport = true;
  let disposed = false;
  let lastFrameAt = 0;
  const frameInterval = 1000 / runtimeProfile.fps;
  const tick = (now: number) => {
    if (!running || disposed) return;
    if (!host.isConnected) {
      running = false;
      return;
    }
    if (lastFrameAt && now - lastFrameAt < frameInterval) {
      frame = requestAnimationFrame(tick);
      return;
    }
    lastFrameAt = now;
    const delta = Math.min(clock.getDelta(), 0.05);
    animationRuntime.mixer?.update(delta);
    controls.update();
    if (hotspotEl && hotspotMesh) {
      const center = new THREE.Box3()
        .setFromObject(hotspotMesh)
        .getCenter(new THREE.Vector3())
        .project(camera);
      const x = (center.x * 0.5 + 0.5) * view.clientWidth;
      const y = (-center.y * 0.5 + 0.5) * view.clientHeight;
      hotspotEl.style.left = `${x}px`;
      hotspotEl.style.top = `${y}px`;
      hotspotEl.style.display =
        center.z > 1 || center.z < -1 ? "none" : "block";
    }
    renderer.render(scene, camera);
    frame = requestAnimationFrame(tick);
  };
  const syncLoop = () => {
    const shouldRun = inViewport && !document.hidden && !disposed && !arActive;
    if (shouldRun && !running) {
      running = true;
      lastFrameAt = 0;
      clock.start();
      frame = requestAnimationFrame(tick);
    } else if (!shouldRun && running) {
      running = false;
      cancelAnimationFrame(frame);
    }
  };
  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      inViewport = entries[0]?.isIntersecting ?? true;
      syncLoop();
    },
    { rootMargin: "240px" },
  );
  visibilityObserver.observe(host);
  const onVisibility = () => syncLoop();
  document.addEventListener("visibilitychange", onVisibility);
  syncLoop();
  (host as any).__configure3dDispose = () => {
    if (disposed) return;
    disposed = true;
    running = false;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", onVisibility);
    visibilityObserver.disconnect();
    resizeObserver.disconnect();
    renderer.setAnimationLoop(null);
    arHitTestSource?.cancel?.();
    arHitTestSource = null;
    if (arSession) void arSession.end().catch(() => {});
    arSession = null;
    arReticle.geometry.dispose();
    if (arReticle.material instanceof THREE.Material)
      arReticle.material.dispose();
    controls.dispose();
    animationRuntime.mixer?.stopAllAction();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(
        (material) => material?.dispose(),
      );
    });
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    host.dataset.configure3dMounted = "0";
    host.dataset.configure3dObserved = "0";
  };
  mountedHosts.add(host);
}

const mountedHosts = new Set<HTMLElement>();
const lazyObserver =
  typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const host = entry.target as HTMLElement;
            lazyObserver?.unobserve(host);
            void mount(host);
          }
        },
        { rootMargin: "360px" },
      )
    : null;
function discover(root: ParentNode = document) {
  root
    .querySelectorAll<HTMLElement>("[data-configure3d-root]")
    .forEach((host) => {
      if (
        host.dataset.configure3dMounted === "1" ||
        host.dataset.configure3dObserved === "1"
      )
        return;
      host.dataset.configure3dObserved = "1";
      if (lazyObserver) lazyObserver.observe(host);
      else void mount(host);
    });
  for (const host of [...mountedHosts]) {
    if (host.isConnected) continue;
    (host as any).__configure3dDispose?.();
    mountedHosts.delete(host);
  }
}

runtimeStyleReady.finally(() => {
  discover();
  new MutationObserver(() => discover()).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
});

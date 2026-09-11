import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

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
type ProductConfig = {
  schemaVersion?: number;
  productName?: string;
  basePrice?: number;
  currency?: string;
  meshes?: MeshConfig[];
  modelFilename?: string | null;
  features?: {
    explode?: boolean;
    dimensions?: boolean;
    hotspots?: boolean;
    dimensionUnit?: "mm" | "cm" | "m" | "in";
    dimensionScale?: number;
    defaultCamera?: "iso" | "front" | "side" | "top";
  };
};
type SelectionState = {
  visible: boolean;
  color: string | null;
  price: number;
  finish: FinishPreset;
  requires: string | null;
};

const style = document.createElement("style");
style.textContent = `
.c3d{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,360px);gap:18px;margin:20px 0;font-family:inherit;color:inherit}.c3d-view-shell{min-width:0;border:1px solid rgba(0,0,0,.12);border-radius:16px;overflow:hidden;background:#f5f5f3}.c3d-toolbar{min-height:48px;padding:8px 10px;border-bottom:1px solid rgba(0,0,0,.09);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:rgba(255,255,255,.96)}.c3d-toolbar-group{display:flex;gap:6px;align-items:center}.c3d-tool{min-height:31px;border:1px solid rgba(0,0,0,.14);border-radius:8px;padding:5px 9px;background:#fff;color:#222;font:inherit;font-size:11px;font-weight:700;cursor:pointer}.c3d-tool:hover,.c3d-tool.active{background:#111;color:#fff;border-color:#111}.c3d-view{position:relative;min-height:540px;background:#f5f5f3}.c3d-view canvas{display:block;width:100%;height:100%;min-height:540px}.c3d-view-overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(245,245,243,.8);backdrop-filter:blur(5px);font-size:12px;font-weight:700;z-index:4}.c3d-spinner{width:15px;height:15px;border-radius:50%;border:2px solid #c8c8c4;border-top-color:#111;animation:c3dspin .7s linear infinite}@keyframes c3dspin{to{transform:rotate(360deg)}}.c3d-view-stats{position:absolute;left:12px;bottom:12px;display:flex;gap:5px;flex-wrap:wrap;pointer-events:none}.c3d-view-stats span{padding:5px 7px;border-radius:7px;background:rgba(17,17,17,.74);color:#fff;font-size:9px;font-weight:700;backdrop-filter:blur(8px)}.c3d-animation{min-height:48px;border-top:1px solid rgba(0,0,0,.09);display:none;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;background:#fff}.c3d-animation.visible{display:flex}.c3d-animation-label{display:grid;gap:1px}.c3d-animation-label strong{font-size:9px;letter-spacing:.1em;text-transform:uppercase}.c3d-animation-label span{font-size:11px;opacity:.65}.c3d-panel{border:1px solid rgba(0,0,0,.12);border-radius:16px;padding:16px;background:#fff;align-self:start;position:sticky;top:16px}.c3d-panel-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.c3d-panel h3{margin:0 0 4px;font-size:18px}.c3d-muted{font-size:12px;opacity:.62}.c3d-badge{padding:5px 7px;border-radius:999px;background:#eef7f1;color:#247143;font-size:9px;font-weight:800;white-space:nowrap}.c3d-options{display:grid;gap:9px;margin:16px 0;max-height:470px;overflow:auto;padding-right:2px}.c3d-option{border:1px solid rgba(0,0,0,.11);border-radius:11px;padding:10px;transition:border-color .15s ease,box-shadow .15s ease}.c3d-option.selected{border-color:#111;box-shadow:0 0 0 1px #111}.c3d-option-top{display:flex;align-items:center;justify-content:space-between;gap:8px}.c3d-option label{display:flex;align-items:center;gap:8px;min-width:0}.c3d-option-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:700}.c3d-focus{border:0;background:transparent;font-size:10px;font-weight:700;opacity:.55;cursor:pointer}.c3d-focus:hover{opacity:1}.c3d-option-controls{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px}.c3d-color{width:38px;height:31px;padding:2px;border:1px solid rgba(0,0,0,.15);border-radius:7px;background:#fff}.c3d-swatches{display:flex;gap:4px;flex-wrap:wrap}.c3d-swatch{width:18px;height:18px;border:1px solid rgba(0,0,0,.2);border-radius:50%;padding:0;cursor:pointer}.c3d-price{font-size:10px;font-weight:750;white-space:nowrap}.c3d-total{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:14px 0;border-top:1px solid rgba(0,0,0,.08);font-weight:700}.c3d-total span:first-child{font-size:12px}.c3d-total [data-total]{font-size:18px}.c3d-actions{display:grid;grid-template-columns:1fr auto;gap:8px}.c3d-button{min-height:46px;border:0;border-radius:9px;background:#111;color:#fff;font-weight:700;cursor:pointer;padding:0 14px}.c3d-button.secondary{background:#f2f2ef;color:#222;border:1px solid rgba(0,0,0,.1);min-width:46px}.c3d-button:disabled{opacity:.5;cursor:not-allowed}.c3d-status{min-height:18px;margin-top:8px;font-size:11px;opacity:.7}.c3d-error{color:#a72727!important;opacity:1}.c3d-foot{display:flex;justify-content:space-between;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid rgba(0,0,0,.08);font-size:9px;opacity:.45}.c3d-native-variants{display:none;margin:14px 0 0;padding:10px;border:1px solid rgba(0,0,0,.1);border-radius:10px;background:#fafaf8}.c3d-native-variants.visible{display:grid;gap:7px}.c3d-native-variants>span{font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;opacity:.55}.c3d-native-variants>div{display:flex;gap:5px;flex-wrap:wrap}.c3d-native-variants button{min-height:30px;border:1px solid rgba(0,0,0,.12);border-radius:8px;background:#fff;padding:5px 9px;font:inherit;font-size:10px;font-weight:700;cursor:pointer}.c3d-native-variants button.active,.c3d-native-variants button:hover{background:#111;color:#fff;border-color:#111}.c3d-view-shell:fullscreen{height:100vh;border-radius:0}.c3d-view-shell:fullscreen .c3d-view{height:calc(100vh - 96px)}.c3d-view-shell:fullscreen .c3d-view canvas{height:100%;min-height:0}.c3d-hotspot{position:absolute;z-index:5;transform:translate(-50%,-115%);display:none;pointer-events:none;padding:6px 9px;border-radius:999px;background:#111;color:#fff;font-size:10px;font-weight:750;box-shadow:0 5px 18px rgba(0,0,0,.22);white-space:nowrap}.c3d-hotspot.visible{display:block}.c3d-option.locked{opacity:.52}.c3d-finish{min-height:30px;border:1px solid rgba(0,0,0,.13);border-radius:8px;background:#fff;padding:4px 7px;font:inherit;font-size:10px;font-weight:650}.c3d-dependency{font-size:9px;opacity:.55;margin-top:6px}.c3d-dimensions{position:absolute;right:12px;bottom:12px;padding:5px 7px;border-radius:7px;background:rgba(255,255,255,.9);color:#222;font-size:9px;font-weight:750;backdrop-filter:blur(8px);pointer-events:none}@media(max-width:840px){.c3d{grid-template-columns:1fr}.c3d-panel{position:static}.c3d-view{min-height:430px}.c3d-view canvas{min-height:430px}}@media(max-width:540px){.c3d-toolbar .camera-group{display:none}.c3d-options{max-height:none}.c3d-view{min-height:370px}.c3d-view canvas{min-height:370px}}
`;
document.head.appendChild(style);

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

function mount(host: HTMLElement) {
  if (host.dataset.configure3dMounted === "1") return;
  host.dataset.configure3dMounted = "1";
  const variantId = Number(host.dataset.variantId || 0);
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
  const features = {
    explode: config.features?.explode !== false,
    dimensions: config.features?.dimensions !== false,
    hotspots: config.features?.hotspots !== false,
    dimensionUnit: config.features?.dimensionUnit ?? "cm",
    dimensionScale: Number(config.features?.dimensionScale ?? 1) || 1,
    defaultCamera: config.features?.defaultCamera ?? "iso",
  };

  host.innerHTML = `<div class="c3d">
    <div class="c3d-view-shell" data-shell>
      <div class="c3d-toolbar">
        <div class="c3d-toolbar-group"><button class="c3d-tool" data-auto type="button">↻ Auto</button><button class="c3d-tool" data-reset type="button">Reset</button>${features.explode ? '<button class="c3d-tool" data-explode type="button">Explode</button>' : ""}</div>
        <div class="c3d-toolbar-group camera-group"><button class="c3d-tool" data-camera="front" type="button">Front</button><button class="c3d-tool" data-camera="side" type="button">Side</button><button class="c3d-tool" data-camera="top" type="button">Top</button><button class="c3d-tool" data-camera="iso" type="button">Iso</button></div>
        <div class="c3d-toolbar-group"><button class="c3d-tool" data-snapshot type="button">⌁ PNG</button><button class="c3d-tool" data-fullscreen type="button">⛶</button></div>
      </div>
      <div class="c3d-view" data-view><div class="c3d-view-overlay" data-loading><span class="c3d-spinner"></span>Loading 3D…</div><div class="c3d-view-stats" data-stats></div>${features.dimensions ? '<div class="c3d-dimensions" data-dimensions></div>' : ""}${features.hotspots ? '<div class="c3d-hotspot" data-hotspot></div>' : ""}</div>
      <div class="c3d-animation" data-animation><div class="c3d-animation-label"><strong>Animation</strong><span data-animation-name></span></div><div class="c3d-toolbar-group"><button class="c3d-tool" data-animation-prev type="button">←</button><button class="c3d-tool" data-animation-toggle type="button">Pause</button><button class="c3d-tool" data-animation-next type="button">→</button></div></div>
    </div>
    <div class="c3d-panel">
      <div class="c3d-panel-head"><div><h3>${title}</h3><div class="c3d-muted">Interactive 3D configuration</div></div><span class="c3d-badge">LIVE 3D</span></div>
      <div class="c3d-native-variants" data-variants></div>
      <div class="c3d-options" data-options></div>
      <div class="c3d-total"><span>Configured total</span><span data-total></span></div>
      <div class="c3d-actions"><button class="c3d-button" data-add type="button">Add configuration to cart</button><button class="c3d-button secondary" data-share type="button" title="Copy shareable configuration link">↗</button></div>
      <div class="c3d-status" data-status></div>
      <div class="c3d-foot"><span>Powered by Configure3D</span><span data-saved>Autosave on</span></div>
    </div>
  </div>`;

  const shell = host.querySelector<HTMLElement>("[data-shell]")!;
  const view = host.querySelector<HTMLElement>("[data-view]")!;
  const options = host.querySelector<HTMLElement>("[data-options]")!;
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
  const coarsePointer = matchMedia("(pointer: coarse)").matches;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({
    antialias: !coarsePointer,
    alpha: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarsePointer ? 1.2 : 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !coarsePointer;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;
  view.insertBefore(renderer.domElement, loading);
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
  const clock = new THREE.Clock();

  const queryState = new URLSearchParams(location.search).get("c3d");
  const sharedState = queryState ? safeBase64Decode(queryState) : null;
  let savedState: any = null;
  try {
    savedState = JSON.parse(localStorage.getItem(storageKey) || "null");
  } catch {}
  const restoreState = sharedState?.selection || savedState?.selection || null;

  function setCamera(direction: THREE.Vector3) {
    if (!bounds) return;
    const d =
      (Math.max(bounds.radius, 0.5) /
        Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) *
      1.12;
    camera.position
      .copy(bounds.center)
      .add(direction.normalize().multiplyScalar(d));
    camera.near = Math.max(d / 100, 0.01);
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
    bounds = { center: s.center.clone(), radius: Math.max(s.radius, 0.5) };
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
  function updateTotal() {
    const extras = [...selected.entries()].reduce((sum, [name, state]) => {
      const rule = ruleMap.get(name);
      const available =
        !rule?.requires || Boolean(selected.get(rule.requires)?.visible);
      return sum + (state.visible && available ? state.price : 0);
    }, 0);
    totalEl.textContent = money(basePrice + extras, currency);
    persist();
  }
  function persist() {
    const payload = {
      version: 1,
      model: modelUrl || "demo",
      selection: Object.fromEntries(selected),
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {}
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
    const distance = Math.max(bounds.radius, 0.5) * 0.42;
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
        if (mesh) applyFinish(mesh, state.finish);
        persist();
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
        if (mesh) mesh.visible = state.visible;
        syncDependencies();
        updateTotal();
      });
      options.appendChild(row);
    });
    syncDependencies();
    updateTotal();
  }
  function syncDependencies() {
    ruleMap.forEach((rule, name) => {
      if (!rule.requires) return;
      const available = Boolean(selected.get(rule.requires)?.visible);
      const state = selected.get(name);
      const mesh = meshMap.get(name);
      const row = options.querySelector<HTMLElement>(
        `[data-mesh="${CSS.escape(name)}"]`,
      );
      const checkbox = row?.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      row?.classList.toggle("locked", !available);
      if (checkbox) checkbox.disabled = !available;
      if (!available && state?.visible) {
        state.visible = false;
        if (checkbox) checkbox.checked = false;
        if (mesh) mesh.visible = false;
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

  if (modelUrl) {
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
      modelUrl,
      (gltf) => {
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
        buildOptions();
        updateStats();
        loading.style.display = "none";
      },
      undefined,
      () => {
        loading.innerHTML = "Could not load the 3D model.";
        loading.classList.add("c3d-error");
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
    const payload = { version: 1, selection: Object.fromEntries(selected) };
    const url = new URL(location.href);
    url.searchParams.set("c3d", safeBase64Encode(payload));
    try {
      if (navigator.share)
        await navigator.share({
          title: `${title} configuration`,
          url: url.toString(),
        });
      else {
        await navigator.clipboard.writeText(url.toString());
        status.textContent = "Shareable configuration link copied.";
      }
    } catch {
      try {
        await navigator.clipboard.writeText(url.toString());
        status.textContent = "Shareable configuration link copied.";
      } catch {
        status.textContent = "Could not copy the share link.";
      }
    }
  };

  addButton.addEventListener("click", async () => {
    if (!variantId) {
      status.textContent = "No Shopify variant is available.";
      status.classList.add("c3d-error");
      return;
    }
    addButton.disabled = true;
    status.classList.remove("c3d-error");
    status.textContent = "Adding configuration…";
    const extra = [...selected.entries()].reduce((sum, [name, state]) => {
      const rule = ruleMap.get(name);
      const available =
        !rule?.requires || Boolean(selected.get(rule.requires)?.visible);
      return sum + (state.visible && available ? state.price : 0);
    }, 0);
    const payload = {
      version: 3,
      model: modelUrl || "demo",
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
                _Configure3DBase: basePrice.toFixed(2),
                _Configure3DExtra: extra.toFixed(2),
                _Configure3DTotal: (basePrice + extra).toFixed(2),
              },
            },
          ],
        }),
      });
      if (!response.ok) throw new Error("Cart request failed");
      status.textContent = "Configuration added to cart.";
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
    renderer.render(scene, camera);
  });
  resizeObserver.observe(view);
  let frame = 0;
  let running = false;
  let inViewport = true;
  let disposed = false;
  const tick = () => {
    if (!running || disposed) return;
    if (!host.isConnected) {
      running = false;
      return;
    }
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
    const shouldRun = inViewport && !document.hidden && !disposed;
    if (shouldRun && !running) {
      running = true;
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
            mount(host);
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
      else mount(host);
    });
  for (const host of [...mountedHosts]) {
    if (host.isConnected) continue;
    (host as any).__configure3dDispose?.();
    mountedHosts.delete(host);
  }
}

discover();
new MutationObserver(() => discover()).observe(document.documentElement, {
  childList: true,
  subtree: true,
});

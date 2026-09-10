import './styles';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

type Rule = { price: number };

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app');

app.innerHTML = `
<main class="app-shell">
  <header class="topbar">
    <div><p class="eyebrow">SHOPIFY 3D PRODUCT CONFIGURATOR</p><h1>Configure3D</h1><p class="subtitle">Upload a GLB, map meshes, price options and publish the same configuration to Shopify.</p></div>
    <div class="topbar-actions"><span class="status-dot"></span><span id="statusText">Demo model loaded</span></div>
  </header>
  <section class="workspace">
    <aside class="panel controls-panel">
      <div class="panel-section">
        <div class="section-heading"><div><p class="label">MODEL</p><h2>3D source</h2></div><button id="demoButton" class="ghost-button" type="button">Reset demo</button></div>
        <label class="upload-box"><strong>Upload .GLB</strong><span>Use a self-contained GLB with embedded textures.</span><input id="modelInput" type="file" accept=".glb,model/gltf-binary" /></label>
        <div class="model-meta"><span id="modelName">Demo Pergola</span><span id="meshCount"></span></div>
      </div>
      <div class="panel-section">
        <p class="label">PRICING</p><h2>Live total</h2>
        <label class="field-label" for="basePrice">Base price</label><div class="money-input"><span>€</span><input id="basePrice" type="number" min="0" step="0.01" value="4000" /></div>
        <div class="price-total"><span>Configured total</span><strong id="totalPrice"></strong></div>
      </div>
      <div class="panel-section"><div class="section-heading"><div><p class="label">MESH MAPPING</p><h2>Parts & options</h2></div><span class="hint">Visible = selected</span></div><div id="meshControls" class="mesh-list"></div></div>
    </aside>
    <section class="viewer-column"><div id="viewer" class="viewer"></div><div class="viewer-footer"><div><span class="label">CUSTOMER PREVIEW</span><strong id="viewerProductName">Demo Pergola</strong></div><div class="footer-price"><span>Live price</span><strong id="viewerPrice"></strong></div></div></section>
    <aside class="panel export-panel">
      <div class="panel-section"><p class="label">SHOPIFY CONFIG</p><h2>Storefront payload</h2><p class="small-copy">Serializable V1 product configuration.</p><button id="generateButton" class="primary-button" type="button">Generate config JSON</button><textarea id="configOutput" spellcheck="false" placeholder="Generate config..."></textarea><button id="downloadButton" class="secondary-button" type="button">Download JSON</button></div>
      <div class="panel-section roadmap-card"><p class="label">V1 CONTRACT</p><ul><li>GLB viewer</li><li>Mesh visibility</li><li>Material color</li><li>Per-option pricing</li><li>Serializable config</li><li>Shopify cart payload</li></ul></div>
    </aside>
  </section>
</main>`;

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const viewer = $<HTMLDivElement>('#viewer');
const modelInput = $<HTMLInputElement>('#modelInput');
const basePriceInput = $<HTMLInputElement>('#basePrice');
const meshControls = $<HTMLDivElement>('#meshControls');
const statusText = $<HTMLElement>('#statusText');
const configOutput = $<HTMLTextAreaElement>('#configOutput');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4f4f3);
const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
viewer.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.2));
const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(4, 8, 5); scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 1.3); fill.position.set(-4, 3, -4); scene.add(fill);
scene.add(new THREE.GridHelper(20, 20, 0xc9c9c9, 0xe3e3e3));
const root = new THREE.Group(); scene.add(root);

const rules = new Map<string, Rule>();
let modelName = 'Demo Pergola';

const meshes = () => {
  const result: THREE.Mesh[] = [];
  root.traverse((object) => { if ((object as THREE.Mesh).isMesh) result.push(object as THREE.Mesh); });
  return result;
};
const safePrice = (value: string) => { const n = Number.parseFloat(value); return Number.isFinite(n) && n > 0 ? n : 0; };
const money = (value: number) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(value);
const materialColor = (mesh: THREE.Mesh) => {
  const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  return m?.color ? `#${m.color.getHexString()}` : null;
};
const setColor = (mesh: THREE.Mesh, color: string) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => { const x = m as THREE.MeshStandardMaterial; if (x?.color) x.color.set(color); });

function updateMeta() {
  $<HTMLElement>('#modelName').textContent = modelName;
  $<HTMLElement>('#viewerProductName').textContent = modelName;
  $<HTMLElement>('#meshCount').textContent = `${meshes().length} meshes`;
}
function total() { return safePrice(basePriceInput.value) + meshes().reduce((sum, mesh) => sum + (mesh.visible ? rules.get(mesh.uuid)?.price ?? 0 : 0), 0); }
function updatePrice() { $<HTMLElement>('#totalPrice').textContent = money(total()); $<HTMLElement>('#viewerPrice').textContent = money(total()); }
function fitCamera() {
  const box = new THREE.Box3().setFromObject(root); if (box.isEmpty()) return;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const d = Math.max(sphere.radius, .5) / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2) * 1.1;
  camera.position.copy(sphere.center).add(new THREE.Vector3(1, .72, 1).normalize().multiplyScalar(d));
  controls.target.copy(sphere.center); controls.update();
}
function clearRoot() { while (root.children.length) root.remove(root.children[0]); rules.clear(); }
function addBox(name: string, size: [number, number, number], pos: [number, number, number], color: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color, roughness: .45, metalness: .25 }));
  mesh.name = name; mesh.position.set(...pos); root.add(mesh); return mesh;
}
function demo() {
  clearRoot(); modelName = 'Demo Pergola'; basePriceInput.value = '4000';
  addBox('Frame_Left_Back',[.14,2.6,.14],[-2,1.3,-1.5],0x252525); addBox('Frame_Right_Back',[.14,2.6,.14],[2,1.3,-1.5],0x252525);
  addBox('Frame_Left_Front',[.14,2.6,.14],[-2,1.3,1.5],0x252525); addBox('Frame_Right_Front',[.14,2.6,.14],[2,1.3,1.5],0x252525);
  addBox('Roof',[4.2,.14,3.2],[0,2.62,0],0x3d3d3d);
  const screen = addBox('Side_Screen',[.06,2.1,2.85],[-1.93,1.35,0],0x8f9da8); rules.set(screen.uuid,{price:600});
  const led = addBox('LED_Lights',[3.5,.035,.035],[0,2.52,0],0xffcc88); const ledMat = led.material as THREE.MeshStandardMaterial; ledMat.emissive.set(0xffaa55); ledMat.emissiveIntensity=2; rules.set(led.uuid,{price:180});
  updateMeta(); rebuildControls(); fitCamera(); updatePrice(); statusText.textContent='Demo model loaded';
}
function rebuildControls() {
  meshControls.innerHTML='';
  meshes().forEach((mesh,index) => {
    if(!rules.has(mesh.uuid)) rules.set(mesh.uuid,{price:0}); const rule=rules.get(mesh.uuid)!; const color=materialColor(mesh);
    const row=document.createElement('div'); row.className='mesh-row';
    row.innerHTML=`<div class="mesh-row-top"><label class="visibility-control"><input class="visibility-input" type="checkbox" ${mesh.visible?'checked':''}><span class="mesh-name"></span></label><span class="mesh-index">${String(index+1).padStart(2,'0')}</span></div><div class="mesh-row-options"><label><span>Color</span><input class="color-input" type="color" value="${color??'#808080'}" ${color?'':'disabled'}></label><label><span>Price +€</span><input class="mesh-price-input" type="number" min="0" step="0.01" value="${rule.price}"></label></div>`;
    row.querySelector<HTMLElement>('.mesh-name')!.textContent=mesh.name||`Mesh ${index+1}`;
    row.querySelector<HTMLInputElement>('.visibility-input')!.addEventListener('change',(e)=>{mesh.visible=(e.target as HTMLInputElement).checked;updatePrice();});
    row.querySelector<HTMLInputElement>('.color-input')!.addEventListener('input',(e)=>setColor(mesh,(e.target as HTMLInputElement).value));
    row.querySelector<HTMLInputElement>('.mesh-price-input')!.addEventListener('input',(e)=>{rule.price=safePrice((e.target as HTMLInputElement).value);updatePrice();});
    meshControls.appendChild(row);
  });
}
function exportConfig() {
  return JSON.stringify({schemaVersion:1,productName:modelName,basePrice:safePrice(basePriceInput.value),currency:'EUR',model:{fileName:modelName},meshes:meshes().map(mesh=>({name:mesh.name,visible:mesh.visible,color:materialColor(mesh),price:rules.get(mesh.uuid)?.price??0})),shopify:{cartProperties:['_configure3d_config','_configure3d_model']}},null,2);
}

new ResizeObserver(()=>{const w=Math.max(viewer.clientWidth,1),h=Math.max(viewer.clientHeight,1);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(viewer);
(function animate(){controls.update();renderer.render(scene,camera);requestAnimationFrame(animate);})();
basePriceInput.addEventListener('input',updatePrice);
$<HTMLButtonElement>('#demoButton').addEventListener('click',()=>{modelInput.value='';configOutput.value='';demo();});
$<HTMLButtonElement>('#generateButton').addEventListener('click',()=>{configOutput.value=exportConfig();statusText.textContent='Storefront config generated';});
$<HTMLButtonElement>('#downloadButton').addEventListener('click',()=>{const text=configOutput.value.trim()||exportConfig();configOutput.value=text;const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='configure3d-product.json';a.click();URL.revokeObjectURL(url);});
modelInput.addEventListener('change',()=>{const file=modelInput.files?.[0];if(!file)return;if(!file.name.toLowerCase().endsWith('.glb')){statusText.textContent='Please select a .GLB';return;}statusText.textContent='Loading GLB…';const url=URL.createObjectURL(file);new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(url,(gltf)=>{URL.revokeObjectURL(url);clearRoot();gltf.scene.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh){m.material=Array.isArray(m.material)?m.material.map(x=>x.clone()):m.material.clone();}});root.add(gltf.scene);modelName=file.name;updateMeta();rebuildControls();fitCamera();updatePrice();statusText.textContent='GLB ready for mapping';},undefined,()=>{URL.revokeObjectURL(url);statusText.textContent='Could not load GLB';});});
demo();

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

type MeshConfig = { name: string; visible?: boolean; color?: string | null; price?: number };
type ProductConfig = { schemaVersion?: number; productName?: string; basePrice?: number; currency?: string; meshes?: MeshConfig[] };

const style = document.createElement('style');
style.textContent = `.c3d{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,340px);gap:18px;margin:20px 0;font-family:inherit}.c3d-view{min-height:520px;border:1px solid rgba(0,0,0,.12);border-radius:14px;overflow:hidden;background:#f5f5f3}.c3d-view canvas{display:block;width:100%;height:100%}.c3d-panel{border:1px solid rgba(0,0,0,.12);border-radius:14px;padding:16px}.c3d-panel h3{margin:0 0 4px}.c3d-muted{font-size:12px;opacity:.65}.c3d-options{display:grid;gap:10px;margin:16px 0}.c3d-option{display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px;border-top:1px solid rgba(0,0,0,.1);padding-top:10px}.c3d-option label{display:flex;align-items:center;gap:8px}.c3d-color{width:42px;height:34px;padding:2px;border:1px solid rgba(0,0,0,.15);border-radius:7px}.c3d-total{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:14px 0;font-weight:700}.c3d-button{width:100%;min-height:46px;border:0;border-radius:9px;background:#111;color:#fff;font-weight:700;cursor:pointer}.c3d-button:disabled{opacity:.5;cursor:not-allowed}.c3d-status{min-height:18px;margin-top:8px;font-size:12px}.c3d-error{color:#a72727}@media(max-width:760px){.c3d{grid-template-columns:1fr}.c3d-view{min-height:400px}}`;
document.head.appendChild(style);

function money(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value);
}

function mount(host: HTMLElement) {
  const variantId = Number(host.dataset.variantId || 0);
  const modelUrl = host.dataset.modelUrl || '';
  const title = host.dataset.productTitle || 'Product';
  const productPrice = Number(host.dataset.productPrice || 0) / 100;
  const configNode = host.querySelector<HTMLScriptElement>('script[type="application/json"]');
  let config: ProductConfig = {};
  try { config = configNode?.textContent ? JSON.parse(configNode.textContent) : {}; } catch { config = {}; }
  const currency = config.currency || host.dataset.currency || 'USD';
  const basePrice = Number.isFinite(config.basePrice) ? Number(config.basePrice) : productPrice;

  host.innerHTML = `<div class="c3d"><div class="c3d-view" data-view></div><div class="c3d-panel"><h3>${title}</h3><div class="c3d-muted">Interactive 3D configuration</div><div class="c3d-options" data-options></div><div class="c3d-total"><span>Configured estimate</span><span data-total></span></div><button class="c3d-button" data-add type="button">Add configuration to cart</button><div class="c3d-status" data-status></div></div></div>`;
  const view = host.querySelector<HTMLElement>('[data-view]')!;
  const options = host.querySelector<HTMLElement>('[data-options]')!;
  const totalEl = host.querySelector<HTMLElement>('[data-total]')!;
  const addButton = host.querySelector<HTMLButtonElement>('[data-add]')!;
  const status = host.querySelector<HTMLElement>('[data-status]')!;

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf5f5f3);
  const camera = new THREE.PerspectiveCamera(38, 1, .01, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.outputColorSpace=THREE.SRGBColorSpace; view.appendChild(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping=true;
  scene.add(new THREE.HemisphereLight(0xffffff,0x777777,2.2)); const light=new THREE.DirectionalLight(0xffffff,3); light.position.set(4,7,5); scene.add(light);
  const root = new THREE.Group(); scene.add(root);
  let loadedMeshes: THREE.Mesh[] = [];
  const selected = new Map<string,{visible:boolean;color:string|null;price:number}>();

  function fit(){const box=new THREE.Box3().setFromObject(root);if(box.isEmpty())return;const s=box.getBoundingSphere(new THREE.Sphere());const d=Math.max(s.radius,.5)/Math.sin(THREE.MathUtils.degToRad(camera.fov)/2)*1.08;camera.position.copy(s.center).add(new THREE.Vector3(1,.7,1).normalize().multiplyScalar(d));controls.target.copy(s.center);controls.update();}
  function updateTotal(){const extras=[...selected.values()].reduce((sum,x)=>sum+(x.visible?x.price:0),0);totalEl.textContent=money(basePrice+extras,currency);}
  function setMeshColor(mesh:THREE.Mesh,color:string){(Array.isArray(mesh.material)?mesh.material:[mesh.material]).forEach(m=>{const x=m as THREE.MeshStandardMaterial;if(x?.color)x.color.set(color);});}
  function buildOptions(){options.innerHTML='';const rules=config.meshes||loadedMeshes.map(m=>({name:m.name,visible:m.visible,color:null,price:0}));rules.forEach((rule,index)=>{const mesh=loadedMeshes.find(m=>m.name===rule.name);const state={visible:rule.visible!==false,color:rule.color??null,price:Number(rule.price)||0};selected.set(rule.name,state);if(mesh){mesh.visible=state.visible;if(state.color)setMeshColor(mesh,state.color);}const row=document.createElement('div');row.className='c3d-option';const left=document.createElement('label');const check=document.createElement('input');check.type='checkbox';check.checked=state.visible;const name=document.createElement('span');name.textContent=rule.name||`Option ${index+1}`;left.append(check,name);row.append(left);if(mesh){const color=document.createElement('input');color.type='color';color.className='c3d-color';color.value=state.color||'#808080';color.addEventListener('input',()=>{state.color=color.value;setMeshColor(mesh,color.value);});row.append(color);}check.addEventListener('change',()=>{state.visible=check.checked;if(mesh)mesh.visible=state.visible;updateTotal();});options.appendChild(row);});updateTotal();}

  if(modelUrl){new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(modelUrl,gltf=>{root.add(gltf.scene);loadedMeshes=[];gltf.scene.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh){m.material=Array.isArray(m.material)?m.material.map(x=>x.clone()):m.material.clone();loadedMeshes.push(m);}});fit();buildOptions();},undefined,()=>{status.textContent='Could not load the 3D model.';status.classList.add('c3d-error');buildOptions();});}else{const box=new THREE.Mesh(new THREE.BoxGeometry(2.8,1.8,2),new THREE.MeshStandardMaterial({color:0x555555}));box.name='Product';root.add(box);loadedMeshes=[box];fit();buildOptions();status.textContent='Add a GLB URL in the app block settings.';}

  addButton.addEventListener('click',async()=>{if(!variantId){status.textContent='No Shopify variant is available.';status.classList.add('c3d-error');return;}addButton.disabled=true;status.classList.remove('c3d-error');status.textContent='Adding configuration…';const payload={model:modelUrl||'demo',selection:Object.fromEntries(selected)};try{const response=await fetch('/cart/add.js',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({items:[{id:variantId,quantity:1,properties:{'_Configure3D':JSON.stringify(payload)}}]})});if(!response.ok)throw new Error('Cart request failed');status.textContent='Configuration added to cart.';}catch{status.textContent='Could not add this configuration to cart.';status.classList.add('c3d-error');}finally{addButton.disabled=false;}});

  new ResizeObserver(()=>{const w=Math.max(view.clientWidth,1),h=Math.max(view.clientHeight,1);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(view);
  (function frame(){controls.update();renderer.render(scene,camera);requestAnimationFrame(frame);})();
}

document.querySelectorAll<HTMLElement>('[data-configure3d-root]').forEach(mount);

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export type MeshRule = {
  name: string;
  visible: boolean;
  color: string | null;
  price: number;
};

type Props = {
  sourceUrl?: string | null;
  localFile?: File | null;
  rules: MeshRule[];
  onMeshesDetected: (rules: MeshRule[]) => void;
};

function meshColor(mesh: THREE.Mesh) {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const candidate = material as THREE.MeshStandardMaterial | undefined;
  return candidate?.color ? `#${candidate.color.getHexString()}` : null;
}

function cloneMeshMaterials(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((material) => material.clone());
    } else if (mesh.material) {
      mesh.material = mesh.material.clone();
    }
  });
}

function setMeshColor(mesh: THREE.Mesh, color: string) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  materials.forEach((material) => {
    const candidate = material as THREE.MeshStandardMaterial;
    if (candidate?.color) candidate.color.set(color);
  });
}

export function ThreePreview({ sourceUrl, localFile, rules, onMeshesDetected }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const onDetectedRef = useRef(onMeshesDetected);
  onDetectedRef.current = onMeshesDetected;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    host.innerHTML = "";
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf7f7f5);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
    camera.position.set(4, 3, 5);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 0.25;
    controls.maxDistance = 100;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x707070, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(5, 8, 5);
    key.castShadow = true;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 1.2);
    fill.position.set(-4, 3, -4);
    scene.add(fill);

    const grid = new THREE.GridHelper(20, 20, 0xc9c9c9, 0xe7e7e7);
    scene.add(grid);

    const root = new THREE.Group();
    scene.add(root);
    meshesRef.current = new Map();

    let objectUrl: string | null = null;
    let disposed = false;

    const fit = () => {
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) return;
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const radius = Math.max(sphere.radius, 0.5);
      const distance = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.08;
      const direction = new THREE.Vector3(1, 0.7, 1).normalize();
      camera.position.copy(sphere.center).add(direction.multiplyScalar(distance));
      camera.near = Math.max(distance / 100, 0.01);
      camera.far = distance * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(sphere.center);
      controls.update();
    };

    const registerModel = (model: THREE.Object3D) => {
      if (disposed) return;
      cloneMeshMaterials(model);
      root.add(model);
      const detected: MeshRule[] = [];
      const used = new Set<string>();
      let index = 0;
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        index += 1;
        let name = mesh.name?.trim() || `Mesh_${index}`;
        if (used.has(name)) name = `${name}_${index}`;
        used.add(name);
        mesh.name = name;
        meshesRef.current.set(name, mesh);
        detected.push({ name, visible: mesh.visible, color: meshColor(mesh), price: 0 });
      });
      fit();
      onDetectedRef.current(detected);
    };

    const source = localFile
      ? (objectUrl = URL.createObjectURL(localFile))
      : sourceUrl || "";

    if (source) {
      new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .load(source, (gltf) => registerModel(gltf.scene), undefined, (error) => {
          console.error("Configure3D model load failed", error);
          if (disposed) return;
          host.dataset.error = "true";
        });
    } else {
      const placeholder = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.5, 2),
        new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.45 }),
      );
      placeholder.name = "Product";
      registerModel(placeholder);
    }

    const resize = () => {
      const width = Math.max(host.clientWidth, 1);
      const height = Math.max(host.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frame = 0;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material) => material?.dispose());
      });
      renderer.dispose();
      meshesRef.current.clear();
      host.innerHTML = "";
    };
  }, [localFile, sourceUrl]);

  useEffect(() => {
    rules.forEach((rule) => {
      const mesh = meshesRef.current.get(rule.name);
      if (!mesh) return;
      mesh.visible = rule.visible;
      if (rule.color) setMeshColor(mesh, rule.color);
    });
  }, [rules]);

  return <div ref={hostRef} className="c3d-admin-viewer" aria-label="3D product preview" />;
}

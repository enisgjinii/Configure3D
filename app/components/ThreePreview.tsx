import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { withDeterministicModelInsights } from "@configure3d/core/model-analysis";
import type { ModelReport, ModelSceneNode } from "@configure3d/core/types";

export type FinishPreset = "original" | "matte" | "gloss" | "metal" | "glass";

export type MeshRule = {
  name: string;
  visible: boolean;
  color: string | null;
  price: number;
  finish?: FinishPreset;
  requires?: string | null;
};

export type ModelStats = ModelReport;

type Props = {
  sourceUrl?: string | null;
  localFile?: File | null;
  rules: MeshRule[];
  onMeshesDetected: (rules: MeshRule[]) => void;
  onStats?: (stats: ModelStats) => void;
  enableExplode?: boolean;
  showDimensions?: boolean;
  dimensionUnit?: string;
  dimensionScale?: number;
  defaultCamera?: CameraPreset;
};

type BackgroundMode = "studio" | "light" | "dark";
type CameraPreset = "iso" | "front" | "side" | "top";

function meshColor(mesh: THREE.Mesh) {
  const material = Array.isArray(mesh.material)
    ? mesh.material[0]
    : mesh.material;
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

function sceneNode(object: THREE.Object3D): ModelSceneNode {
  const mesh = object as THREE.Mesh;
  return {
    name: object.name?.trim() || object.type,
    type: object.type,
    ...(mesh.isMesh ? { meshRef: mesh.name } : {}),
    children: object.children.map(sceneNode),
  };
}

function materialTextures(material: THREE.Material) {
  return Object.entries(material)
    .filter(([, value]) =>
      Boolean((value as THREE.Texture | undefined)?.isTexture),
    )
    .map(([role, value]) => [role, value as THREE.Texture] as const);
}

function setMeshColor(mesh: THREE.Mesh, color: string) {
  const materials = Array.isArray(mesh.material)
    ? mesh.material
    : [mesh.material];
  materials.forEach((material) => {
    const candidate = material as THREE.MeshStandardMaterial;
    if (candidate?.color) candidate.color.set(color);
  });
}

function applyFinishPreset(
  mesh: THREE.Mesh,
  preset: FinishPreset = "original",
) {
  const materials = Array.isArray(mesh.material)
    ? mesh.material
    : [mesh.material];
  materials.forEach((material) => {
    const candidate = material as THREE.MeshPhysicalMaterial;
    if (!candidate) return;
    if ((candidate.userData as any).configure3dBasePbr == null) {
      (candidate.userData as any).configure3dBasePbr = {
        roughness: candidate.roughness,
        metalness: candidate.metalness,
        transparent: candidate.transparent,
        opacity: candidate.opacity,
        transmission: "transmission" in candidate ? candidate.transmission : 0,
        clearcoat: "clearcoat" in candidate ? candidate.clearcoat : 0,
      };
    }
    const base = (candidate.userData as any).configure3dBasePbr;
    candidate.transparent = base.transparent;
    candidate.opacity = base.opacity;
    candidate.roughness = base.roughness;
    candidate.metalness = base.metalness;
    if ("transmission" in candidate) candidate.transmission = base.transmission;
    if ("clearcoat" in candidate) candidate.clearcoat = base.clearcoat;
    if (preset === "matte") {
      candidate.roughness = 0.88;
      candidate.metalness = Math.min(candidate.metalness, 0.08);
    }
    if (preset === "gloss") {
      candidate.roughness = 0.12;
      if ("clearcoat" in candidate) candidate.clearcoat = 0.75;
    }
    if (preset === "metal") {
      candidate.roughness = 0.22;
      candidate.metalness = 0.92;
    }
    if (preset === "glass") {
      candidate.roughness = 0.08;
      candidate.metalness = 0;
      candidate.transparent = true;
      candidate.opacity = 0.58;
      if ("transmission" in candidate) candidate.transmission = 0.72;
    }
    candidate.needsUpdate = true;
  });
}

export function ThreePreview({
  sourceUrl,
  localFile,
  rules,
  onMeshesDetected,
  onStats,
  enableExplode = true,
  showDimensions = true,
  dimensionUnit = "m",
  dimensionScale = 1,
  defaultCamera = "iso",
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const onDetectedRef = useRef(onMeshesDetected);
  const onStatsRef = useRef(onStats);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const boundsRef = useRef<{ center: THREE.Vector3; radius: number } | null>(
    null,
  );
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const clockRef = useRef(new THREE.Clock());
  const actionsRef = useRef<THREE.AnimationAction[]>([]);
  const variantApplyRef = useRef<((index: number) => Promise<void>) | null>(
    null,
  );
  const rootRef = useRef<THREE.Group | null>(null);
  const explodeMetaRef = useRef<
    Map<string, { original: THREE.Vector3; direction: THREE.Vector3 }>
  >(new Map());

  const [autoRotate, setAutoRotate] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [background, setBackground] = useState<BackgroundMode>("studio");
  const [animationPlaying, setAnimationPlaying] = useState(true);
  const [animations, setAnimations] = useState<string[]>([]);
  const [activeAnimation, setActiveAnimation] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [stats, setStats] = useState<ModelStats>({
    meshes: 0,
    triangles: 0,
    materials: 0,
    animations: 0,
  });
  const [variants, setVariants] = useState<string[]>([]);
  const [activeVariant, setActiveVariant] = useState(-1);
  const [exploded, setExploded] = useState(false);

  onDetectedRef.current = onMeshesDetected;
  onStatsRef.current = onStats;

  const applyCameraPreset = (preset: CameraPreset) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const bounds = boundsRef.current;
    if (!camera || !controls || !bounds) return;
    const distance =
      (Math.max(bounds.radius, 0.001) /
        Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) *
      1.12;
    const directions: Record<CameraPreset, THREE.Vector3> = {
      iso: new THREE.Vector3(1, 0.72, 1),
      front: new THREE.Vector3(0, 0.08, 1),
      side: new THREE.Vector3(1, 0.08, 0),
      top: new THREE.Vector3(0.001, 1, 0.001),
    };
    camera.position
      .copy(bounds.center)
      .add(directions[preset].normalize().multiplyScalar(distance));
    camera.near = Math.max(distance / 100, 0.0001);
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    controls.target.copy(bounds.center);
    controls.update();
  };

  const downloadSnapshot = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.render(sceneRef.current!, cameraRef.current!);
    renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.download = `configure3d-${Date.now()}.png`;
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  };

  const toggleFullscreen = async () => {
    const shell = shellRef.current;
    if (!shell) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await shell.requestFullscreen();
  };

  const selectVariant = async (index: number) => {
    if (!variantApplyRef.current) return;
    await variantApplyRef.current(index);
    setActiveVariant(index);
  };

  const selectAnimation = (index: number) => {
    if (!actionsRef.current.length) return;
    const next = Math.max(0, Math.min(index, actionsRef.current.length - 1));
    actionsRef.current.forEach((action, actionIndex) => {
      if (actionIndex === next) action.reset().fadeIn(0.22).play();
      else action.fadeOut(0.22);
    });
    setActiveAnimation(next);
    setAnimationPlaying(true);
  };

  useEffect(() => {
    if (controlsRef.current) {
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      controlsRef.current.autoRotate = autoRotate && !reducedMotion;
    }
  }, [autoRotate]);

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = gridVisible;
  }, [gridVisible]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.background = new THREE.Color(
      background === "dark"
        ? 0x111214
        : background === "light"
          ? 0xffffff
          : 0xf3f4f2,
    );
  }, [background]);

  useEffect(() => {
    const action = actionsRef.current[activeAnimation];
    if (!action) return;
    action.paused = !animationPlaying;
  }, [animationPlaying, activeAnimation]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    host.innerHTML = "";
    setLoading(Boolean(localFile || sourceUrl));
    setLoadError(false);
    setAnimations([]);
    setVariants([]);
    setActiveVariant(-1);
    variantApplyRef.current = null;
    setStats({
      meshes: 0,
      triangles: 0,
      materials: 0,
      animations: 0,
    });

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(
      background === "dark"
        ? 0x111214
        : background === "light"
          ? 0xffffff
          : 0xf3f4f2,
    );
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
    camera.position.set(4, 3, 5);
    cameraRef.current = camera;

    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const hardwareConcurrency = navigator.hardwareConcurrency || 4;
    const deviceMemory =
      (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    const constrainedDevice =
      coarsePointer || hardwareConcurrency <= 4 || deviceMemory <= 4;
    const maxPixelRatio = constrainedDevice
      ? 1.15
      : hardwareConcurrency <= 8
        ? 1.4
        : 1.6;
    const targetFrameRate = constrainedDevice ? 30 : 45;
    const renderer = new THREE.WebGLRenderer({
      antialias: !constrainedDevice,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !constrainedDevice;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 0.001;
    controls.maxDistance = 100;
    controls.autoRotate = autoRotate && !reducedMotion;
    controls.autoRotateSpeed = 1.25;
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x667078, 2.25));
    const key = new THREE.DirectionalLight(0xffffff, 3.6);
    key.position.set(5, 8, 5);
    key.castShadow = true;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xcfe1ff, 1.35);
    fill.position.set(-4, 3, -4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffead1, 1.05);
    rim.position.set(0, 6, -6);
    scene.add(rim);

    const grid = new THREE.GridHelper(20, 20, 0xbfc1bd, 0xe4e6e2);
    grid.position.y = -0.002;
    grid.visible = gridVisible;
    gridRef.current = grid;
    scene.add(grid);

    const root = new THREE.Group();
    rootRef.current = root;
    scene.add(root);
    meshesRef.current = new Map();
    explodeMetaRef.current = new Map();
    setExploded(false);

    let objectUrl: string | null = null;
    let disposed = false;

    const fit = () => {
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) return;
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const radius = Math.max(sphere.radius, 0.001);
      boundsRef.current = { center: sphere.center.clone(), radius };
      const distance =
        (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.12;
      camera.position
        .copy(sphere.center)
        .add(
          new THREE.Vector3(1, 0.72, 1).normalize().multiplyScalar(distance),
        );
      camera.near = Math.max(distance / 100, 0.0001);
      camera.far = distance * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(sphere.center);
      controls.update();
      grid.position.y = box.min.y;
      window.requestAnimationFrame(() => applyCameraPreset(defaultCamera));
    };

    const registerModel = (
      model: THREE.Object3D,
      gltfAnimations: THREE.AnimationClip[] = [],
      cameras: THREE.Camera[] = [],
    ) => {
      if (disposed) return;
      root.add(model);
      const detected: MeshRule[] = [];
      const used = new Set<string>();
      const materialSet = new Set<THREE.Material>();
      const materialMeshes = new Map<THREE.Material, Set<string>>();
      const materialNames = new Map<THREE.Material, string>();
      const usedMaterialNames = new Set<string>();
      const textureSet = new Set<THREE.Texture>();
      const textureRoles = new Map<THREE.Texture, Set<string>>();
      const textureNames = new Map<THREE.Texture, string>();
      const meshDetails: NonNullable<ModelReport["meshDetails"]> = [];
      let index = 0;
      let materialIndex = 0;
      let textureIndex = 0;

      const getMaterialName = (material: THREE.Material) => {
        const existing = materialNames.get(material);
        if (existing) return existing;
        materialIndex += 1;
        const base = material.name?.trim() || `Material_${materialIndex}`;
        let name = base;
        let suffix = 2;
        while (usedMaterialNames.has(name)) name = `${base}_${suffix++}`;
        usedMaterialNames.add(name);
        materialNames.set(material, name);
        return name;
      };

      const getTextureName = (texture: THREE.Texture) => {
        const existing = textureNames.get(texture);
        if (existing) return existing;
        textureIndex += 1;
        const name = texture.name?.trim() || `Texture_${textureIndex}`;
        textureNames.set(texture, name);
        return name;
      };
      let triangles = 0;
      let vertices = 0;
      let drawCalls = 0;
      let maxTextureSize = 0;
      let textureMemoryBytes = 0;
      let allMeshesHaveUv = true;
      model.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        index += 1;
        let name = mesh.name?.trim() || `Mesh_${index}`;
        if (used.has(name)) name = `${name}_${index}`;
        used.add(name);
        mesh.name = name;
        meshesRef.current.set(name, mesh);
        detected.push({
          name,
          visible: mesh.visible,
          color: meshColor(mesh),
          price: 0,
          finish: "original",
          requires: null,
        });
        const geometry = mesh.geometry as THREE.BufferGeometry;
        const meshVertices = geometry.attributes.position?.count ?? 0;
        const meshTriangles = geometry.index
          ? geometry.index.count / 3
          : meshVertices / 3;
        const meshHasUv = Boolean(geometry.attributes.uv);
        const materials = (
          Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        ).filter(Boolean) as THREE.Material[];
        const meshMaterialNames = materials.map(getMaterialName);
        vertices += meshVertices;
        triangles += meshTriangles;
        allMeshesHaveUv = allMeshesHaveUv && meshHasUv;
        drawCalls += Math.max(1, geometry.groups.length || materials.length);
        for (const material of materials) {
          materialSet.add(material);
          const refs = materialMeshes.get(material) ?? new Set<string>();
          refs.add(name);
          materialMeshes.set(material, refs);
          for (const [role, texture] of materialTextures(material)) {
            const roles = textureRoles.get(texture) ?? new Set<string>();
            roles.add(role);
            textureRoles.set(texture, roles);
            if (!textureSet.has(texture)) {
              textureSet.add(texture);
              const image = texture.image as
                { width?: number; height?: number } | undefined;
              const width = Number(image?.width ?? 0);
              const height = Number(image?.height ?? 0);
              maxTextureSize = Math.max(maxTextureSize, width, height);
              if (width && height)
                textureMemoryBytes += Math.round(width * height * 4 * (4 / 3));
            }
          }
        }
        meshDetails.push({
          name,
          vertices: meshVertices,
          triangles: Math.round(meshTriangles),
          materialNames: meshMaterialNames,
          hasUv: meshHasUv,
          visible: mesh.visible,
        });
      });

      // Analyze the original glTF material graph before cloning materials for
      // interactive per-mesh editing. This preserves accurate shared-material counts.
      cloneMeshMaterials(model);
      model.updateMatrixWorld(true);
      const modelBox = new THREE.Box3().setFromObject(model);
      const modelCenter = modelBox.getCenter(new THREE.Vector3());
      const modelSize = modelBox.getSize(new THREE.Vector3());
      meshesRef.current.forEach((mesh, name) => {
        const meshCenter = new THREE.Box3()
          .setFromObject(mesh)
          .getCenter(new THREE.Vector3());
        const directionWorld = meshCenter.sub(modelCenter);
        if (directionWorld.lengthSq() < 1e-8) directionWorld.set(1, 0.25, 0);
        directionWorld.normalize();
        const parentQuaternion = new THREE.Quaternion();
        mesh.parent?.getWorldQuaternion(parentQuaternion);
        const directionLocal = directionWorld
          .applyQuaternion(parentQuaternion.invert())
          .normalize();
        explodeMetaRef.current.set(name, {
          original: mesh.position.clone(),
          direction: directionLocal,
        });
      });

      if (gltfAnimations.length) {
        const mixer = new THREE.AnimationMixer(model);
        mixerRef.current = mixer;
        const actions = gltfAnimations.map((clip) => mixer.clipAction(clip));
        actionsRef.current = actions;
        actions[0]?.play();
        setAnimations(
          gltfAnimations.map(
            (clip, animationIndex) =>
              clip.name || `Animation ${animationIndex + 1}`,
          ),
        );
        setActiveAnimation(0);
        setAnimationPlaying(true);
      } else {
        mixerRef.current = null;
        actionsRef.current = [];
      }

      const materialDetails = [...materialSet].map((material) => {
        const standard = material as THREE.MeshStandardMaterial;
        return {
          name: getMaterialName(material),
          meshRefs: [...(materialMeshes.get(material) ?? [])],
          color: standard.color ? `#${standard.color.getHexString()}` : null,
          roughness:
            typeof standard.roughness === "number" ? standard.roughness : null,
          metalness:
            typeof standard.metalness === "number" ? standard.metalness : null,
          textureNames: materialTextures(material).map(([, texture]) =>
            getTextureName(texture),
          ),
        };
      });
      const textureDetails = [...textureSet].map((texture) => {
        const image = texture.image as
          { width?: number; height?: number } | undefined;
        const width = Number(image?.width ?? 0) || undefined;
        const height = Number(image?.height ?? 0) || undefined;
        return {
          name: getTextureName(texture),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
          ...(width && height
            ? { estimatedBytes: Math.round(width * height * 4 * (4 / 3)) }
            : {}),
          roles: [...(textureRoles.get(texture) ?? [])].sort(),
        };
      });
      const duplicateSignatures = new Map<string, string[]>();
      [...materialSet].forEach((material) => {
        const standard = material as THREE.MeshStandardMaterial;
        const signature = JSON.stringify({
          type: material.type,
          color: standard.color?.getHexString() ?? null,
          roughness:
            typeof standard.roughness === "number" ? standard.roughness : null,
          metalness:
            typeof standard.metalness === "number" ? standard.metalness : null,
          opacity: material.opacity,
          transparent: material.transparent,
          textures: materialTextures(material)
            .map(([role, texture]) => [
              role,
              texture.source?.uuid ?? texture.uuid,
            ])
            .sort(([a], [b]) => a.localeCompare(b)),
        });
        const names = duplicateSignatures.get(signature) ?? [];
        names.push(getMaterialName(material));
        duplicateSignatures.set(signature, names);
      });

      const nextStats: ModelStats = withDeterministicModelInsights({
        ...(localFile ? { fileSizeBytes: localFile.size } : {}),
        meshes: detected.length,
        triangles: Math.round(triangles),
        materials: materialSet.size,
        vertices,
        textures: textureSet.size,
        animations: gltfAnimations.length,
        animationNames: gltfAnimations.map(
          (clip, animationIndex) =>
            clip.name || `Animation ${animationIndex + 1}`,
        ),
        cameraCount: cameras.length,
        dimensions: {
          width: modelSize.x,
          height: modelSize.y,
          depth: modelSize.z,
          unit: "m",
        },
        drawCalls,
        textureMemoryBytes,
        maxTextureSize,
        hasUv: detected.length ? allMeshesHaveUv : false,
        scene: [sceneNode(model)],
        meshDetails,
        materialDetails,
        textureDetails,
        duplicateMaterialGroups: [...duplicateSignatures.values()].filter(
          (names) => names.length > 1,
        ),
      });
      setStats(nextStats);
      onStatsRef.current?.(nextStats);
      fit();
      onDetectedRef.current(detected);
      setLoading(false);
    };

    const source = localFile
      ? (objectUrl = URL.createObjectURL(localFile))
      : sourceUrl || "";

    if (source) {
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
        source,
        (gltf) => {
          const variantExtension = (gltf.userData as any)?.gltfExtensions
            ?.KHR_materials_variants;
          const variantNames = Array.isArray(variantExtension?.variants)
            ? variantExtension.variants.map(
                (variant: any, variantIndex: number) =>
                  variant?.name || `Variant ${variantIndex + 1}`,
              )
            : [];
          if (variantNames.length) {
            setVariants(variantNames);
            gltf.scene.traverse((object) => {
              const mesh = object as THREE.Mesh;
              if (mesh.isMesh)
                (mesh.userData as any).configure3dOriginalMaterial =
                  mesh.material;
            });
            variantApplyRef.current = async (variantIndex: number) => {
              const pending: Promise<void>[] = [];
              gltf.scene.traverse((object) => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh) return;
                const definition = (mesh.userData as any)?.gltfExtensions
                  ?.KHR_materials_variants;
                const mapping = definition?.mappings?.find((entry: any) =>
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
                } else if ((mesh.userData as any).configure3dOriginalMaterial) {
                  const original = (mesh.userData as any)
                    .configure3dOriginalMaterial;
                  mesh.material = Array.isArray(original)
                    ? original.map((material: THREE.Material) =>
                        material.clone(),
                      )
                    : original.clone();
                }
              });
              await Promise.all(pending);
            };
          }
          registerModel(gltf.scene, gltf.animations, gltf.cameras);
        },
        undefined,
        (error) => {
          console.error("Configure3D model load failed", error);
          if (disposed) return;
          setLoading(false);
          setLoadError(true);
          host.dataset.error = "true";
        },
      );
    } else {
      const placeholder = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 1.5, 2),
        new THREE.MeshPhysicalMaterial({
          color: 0x34383d,
          roughness: 0.32,
          metalness: 0.28,
          clearcoat: 0.55,
        }),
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
    let running = false;
    let inViewport = true;
    let lastFrameAt = 0;
    const frameInterval = 1000 / targetFrameRate;
    const tick = (now: number) => {
      if (!running || disposed) return;
      if (lastFrameAt && now - lastFrameAt < frameInterval) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      lastFrameAt = now;
      const delta = Math.min(clockRef.current.getDelta(), 0.05);
      mixerRef.current?.update(delta);
      controls.update();
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(tick);
    };
    const syncLoop = () => {
      const shouldRun = inViewport && !document.hidden && !disposed;
      if (shouldRun && !running) {
        running = true;
        lastFrameAt = 0;
        clockRef.current.start();
        frame = window.requestAnimationFrame(tick);
      } else if (!shouldRun && running) {
        running = false;
        window.cancelAnimationFrame(frame);
      }
    };
    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        inViewport = entries[0]?.isIntersecting ?? true;
        syncLoop();
      },
      { rootMargin: "200px" },
    );
    visibilityObserver.observe(host);
    const onVisibility = () => syncLoop();
    document.addEventListener("visibilitychange", onVisibility);
    syncLoop();

    return () => {
      disposed = true;
      running = false;
      window.cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      visibilityObserver.disconnect();
      observer.disconnect();
      controls.dispose();
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      actionsRef.current = [];
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        materials.forEach((material) => material?.dispose());
      });
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      rendererRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      sceneRef.current = null;
      gridRef.current = null;
      boundsRef.current = null;
      rootRef.current = null;
      explodeMetaRef.current.clear();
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
      applyFinishPreset(mesh, rule.finish ?? "original");
    });
  }, [rules]);

  useEffect(() => {
    const bounds = boundsRef.current;
    const distance = Math.max(bounds?.radius ?? 1, 0.001) * 0.42;
    explodeMetaRef.current.forEach((meta, name) => {
      const mesh = meshesRef.current.get(name);
      if (!mesh) return;
      mesh.position.copy(meta.original);
      if (exploded && enableExplode)
        mesh.position.addScaledVector(meta.direction, distance);
    });
  }, [exploded, enableExplode, rules]);

  return (
    <div ref={shellRef} className="c3d-viewer-shell">
      <div className="c3d-viewer-toolbar" aria-label="3D studio controls">
        <s-stack direction="inline" gap="small-100" alignItems="center">
          <s-button
            variant={autoRotate ? "primary" : "tertiary"}
            tone="neutral"
            onClick={() => setAutoRotate((value) => !value)}
          >
            Auto rotate
          </s-button>
          <s-button
            variant={gridVisible ? "primary" : "tertiary"}
            tone="neutral"
            onClick={() => setGridVisible((value) => !value)}
          >
            Grid
          </s-button>
          {enableExplode && (
            <s-button
              variant={exploded ? "primary" : "tertiary"}
              tone="neutral"
              onClick={() => setExploded((value) => !value)}
            >
              Explode
            </s-button>
          )}
          <s-select
            label="Background"
            value={background}
            onChange={(event: any) =>
              setBackground(event.currentTarget.value as BackgroundMode)
            }
          >
            <s-option value="studio">Studio</s-option>
            <s-option value="light">Light</s-option>
            <s-option value="dark">Dark</s-option>
          </s-select>
        </s-stack>
        <div className="c3d-camera-presets">
          <s-stack direction="inline" gap="small-100" alignItems="center">
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() => applyCameraPreset("front")}
            >
              Front
            </s-button>
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() => applyCameraPreset("side")}
            >
              Side
            </s-button>
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() => applyCameraPreset("top")}
            >
              Top
            </s-button>
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() => applyCameraPreset("iso")}
            >
              Iso
            </s-button>
          </s-stack>
        </div>
        <s-stack direction="inline" gap="small-100" alignItems="center">
          <s-button
            variant="tertiary"
            tone="neutral"
            onClick={downloadSnapshot}
          >
            PNG
          </s-button>
          <s-button
            variant="tertiary"
            tone="neutral"
            onClick={toggleFullscreen}
          >
            Fullscreen
          </s-button>
        </s-stack>
      </div>

      <div className="c3d-viewer-stage">
        <div
          ref={hostRef}
          className="c3d-admin-viewer"
          aria-label="3D product preview"
        />
        {loading && (
          <div className="c3d-viewer-overlay">
            <span className="c3d-spinner" />
            Loading 3D model…
          </div>
        )}
        {loadError && (
          <div className="c3d-viewer-overlay error">
            This GLB could not be rendered.
          </div>
        )}
        <div className="c3d-viewer-stats">
          <span>{stats.meshes} meshes</span>
          <span>{stats.triangles.toLocaleString()} tris</span>
          <span>{stats.materials} materials</span>
          {(stats.cameraCount ?? 0) > 0 && (
            <span>{stats.cameraCount} cameras</span>
          )}
          {showDimensions && stats.dimensions && (
            <span>
              {(stats.dimensions.width * dimensionScale).toFixed(1)} ×{" "}
              {(stats.dimensions.height * dimensionScale).toFixed(1)} ×{" "}
              {(stats.dimensions.depth * dimensionScale).toFixed(1)}{" "}
              {dimensionUnit}
            </span>
          )}
        </div>
      </div>

      {variants.length > 0 && (
        <div className="c3d-variant-bar">
          <s-grid gap="small-100">
            <s-text type="strong">Material variant</s-text>
            <s-text color="subdued">
              {activeVariant >= 0 ? variants[activeVariant] : "Original"}
            </s-text>
          </s-grid>
          <s-stack direction="inline" gap="small-100">
            {variants.map((variant, index) => (
              <s-button
                key={variant}
                variant={activeVariant === index ? "primary" : "tertiary"}
                tone="neutral"
                onClick={() => selectVariant(index)}
              >
                {variant}
              </s-button>
            ))}
          </s-stack>
        </div>
      )}
      {animations.length > 0 && (
        <div className="c3d-animation-bar">
          <s-grid gap="small-100">
            <s-text type="strong">Animation</s-text>
            <s-text color="subdued">{animations[activeAnimation]}</s-text>
          </s-grid>
          <s-stack direction="inline" gap="small-100">
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() =>
                selectAnimation(
                  (activeAnimation - 1 + animations.length) % animations.length,
                )
              }
            >
              Previous
            </s-button>
            <s-button
              variant="secondary"
              onClick={() => setAnimationPlaying((value) => !value)}
            >
              {animationPlaying ? "Pause" : "Play"}
            </s-button>
            <s-button
              variant="tertiary"
              tone="neutral"
              onClick={() =>
                selectAnimation((activeAnimation + 1) % animations.length)
              }
            >
              Next
            </s-button>
          </s-stack>
        </div>
      )}
    </div>
  );
}

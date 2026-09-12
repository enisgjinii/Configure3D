import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  inspect,
  meshopt,
  prune,
  textureCompress,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

export type ModelOptimizationReport = {
  version: 1;
  createdAt: string;
  strategy: "runtime-balanced";
  originalBytes: number;
  optimizedBytes: number;
  bytesSaved: number;
  reductionPercent: number;
  geometryCompression: "meshopt";
  maxTextureSize: number;
  textureFormatPolicy: "preserve";
  textureResizeApplied: boolean;
  worthUsing: boolean;
  before: {
    meshes: number;
    primitives: number;
    vertices: number;
    triangles: number;
    textures: number;
    materials: number;
  };
  after: {
    meshes: number;
    primitives: number;
    vertices: number;
    triangles: number;
    textures: number;
    materials: number;
  };
  steps: string[];
};

function reportTotals(report: Awaited<ReturnType<typeof inspect>>) {
  const meshes = report.meshes?.properties ?? [];
  const textures = report.textures?.properties ?? [];
  const materials = report.materials?.properties ?? [];
  return {
    meshes: meshes.length,
    primitives: meshes.reduce((sum, mesh) => sum + mesh.meshPrimitives, 0),
    vertices: meshes.reduce((sum, mesh) => sum + mesh.vertices, 0),
    triangles: meshes.reduce(
      (sum, mesh) =>
        sum + (mesh.mode.includes("TRIANGLES") ? mesh.glPrimitives : 0),
      0,
    ),
    textures: textures.length,
    materials: materials.length,
  };
}

function resolutionExceeds(value: string, limit: number) {
  const match = value.match(/(\d+)x(\d+)/i);
  if (!match) return false;
  return Number(match[1]) > limit || Number(match[2]) > limit;
}

export async function optimizeGlbBytes(
  input: Uint8Array,
  options: { maxTextureSize?: number } = {},
) {
  const maxTextureSize = Math.max(
    512,
    Math.min(4096, options.maxTextureSize ?? 2048),
  );
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "meshopt.encoder": MeshoptEncoder,
      "meshopt.decoder": MeshoptDecoder,
    });
  const document = await io.readBinary(input);
  const beforeInspect = inspect(document);
  const textureResizeApplied = (beforeInspect.textures?.properties ?? []).some(
    (texture) => resolutionExceeds(texture.resolution, maxTextureSize),
  );

  const transforms = [dedup(), prune(), weld()];
  if (textureResizeApplied) {
    transforms.push(
      textureCompress({
        encoder: sharp,
        resize: [maxTextureSize, maxTextureSize],
      }),
    );
  }
  transforms.push(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await document.transform(...transforms);

  const afterInspect = inspect(document);
  const output = await io.writeBinary(document);
  const before = reportTotals(beforeInspect);
  const after = reportTotals(afterInspect);
  const rawBytesSaved = input.byteLength - output.byteLength;
  const bytesSaved = Math.max(0, rawBytesSaved);
  const reductionPercent = input.byteLength
    ? Math.round((rawBytesSaved / input.byteLength) * 1000) / 10
    : 0;
  const worthUsing = rawBytesSaved > Math.max(1024, input.byteLength * 0.01);

  const report: ModelOptimizationReport = {
    version: 1,
    createdAt: new Date().toISOString(),
    strategy: "runtime-balanced",
    originalBytes: input.byteLength,
    optimizedBytes: output.byteLength,
    bytesSaved,
    reductionPercent,
    geometryCompression: "meshopt",
    maxTextureSize,
    textureFormatPolicy: "preserve",
    textureResizeApplied,
    worthUsing,
    before,
    after,
    steps: [
      "Deduplicated shared resources",
      "Pruned unused graph resources",
      "Welded compatible mesh vertices",
      ...(textureResizeApplied
        ? [
            `Resized oversized textures to max ${maxTextureSize}px while preserving source formats`,
          ]
        : [
            "Kept texture resolution unchanged because all textures were already within the runtime budget",
          ]),
      "Applied EXT_meshopt_compression for runtime geometry delivery",
      ...(worthUsing
        ? ["Candidate passed the minimum 1% / 1 KB size-improvement gate"]
        : [
            "Candidate did not beat the source size enough; preserve the source instead of shipping a worse derivative",
          ]),
    ],
  };

  return { bytes: output, report };
}

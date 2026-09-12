import type {
  PersonalizationLayer,
  PersonalizationZone,
  ProductGraph,
} from "./types";

function xml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function getPersonalizationZones(graph: ProductGraph) {
  return graph.personalization?.zones ?? [];
}

export function personalizationSafeRect(zone: PersonalizationZone) {
  const x = Math.max(0, zone.safeArea.leftMm);
  const y = Math.max(0, zone.safeArea.topMm);
  const width = Math.max(
    0,
    zone.widthMm - zone.safeArea.leftMm - zone.safeArea.rightMm,
  );
  const height = Math.max(
    0,
    zone.heightMm - zone.safeArea.topMm - zone.safeArea.bottomMm,
  );
  return { x, y, width, height };
}

export function layerInsideSafeArea(
  zone: PersonalizationZone,
  layer: PersonalizationLayer,
) {
  const safe = personalizationSafeRect(zone);
  return (
    layer.xMm >= safe.x &&
    layer.yMm >= safe.y &&
    layer.xMm + layer.widthMm <= safe.x + safe.width &&
    layer.yMm + layer.heightMm <= safe.y + safe.height
  );
}

export function buildPersonalizationProductionSummary(graph: ProductGraph) {
  return getPersonalizationZones(graph).map((zone) => ({
    id: zone.id,
    name: zone.name,
    trimSizeMm: { width: zone.widthMm, height: zone.heightMm },
    bleedMm: zone.bleedMm,
    dpi: zone.dpi,
    safeAreaMm: zone.safeArea,
    targetMeshRefs: zone.targetMeshRefs,
    layers: [...zone.layers]
      .sort((a, b) => a.zIndex - b.zIndex)
      .map((layer) => ({
        id: layer.id,
        type: layer.type,
        label: layer.label,
        placementMm: {
          x: layer.xMm,
          y: layer.yMm,
          width: layer.widthMm,
          height: layer.heightMm,
          rotation: layer.rotationDeg,
        },
        opacity: layer.opacity,
        safe: layerInsideSafeArea(zone, layer),
        ...(layer.type === "text"
          ? {
              defaultText: layer.defaultText,
              fontFamily: layer.fontFamily,
              fontSizeMm: layer.fontSizeMm,
              color: layer.color,
              align: layer.align,
            }
          : layer.type === "image"
            ? {
                sourceUrl: layer.sourceUrl,
                shopifyFileId: layer.shopifyFileId ?? null,
                originalFilename: layer.originalFilename ?? null,
                fit: layer.fit,
              }
            : {
                customerUpload: true,
                maxFileSizeBytes: layer.maxFileSizeBytes,
                fit: layer.fit,
              }),
      })),
  }));
}

export function renderPersonalizationSvg(
  zone: PersonalizationZone,
  options?: {
    values?: Record<string, string>;
    embeddedAssets?: Record<string, string>;
    includeGuides?: boolean;
  },
) {
  const bleed = Math.max(0, zone.bleedMm);
  const totalWidth = zone.widthMm + bleed * 2;
  const totalHeight = zone.heightMm + bleed * 2;
  const safe = personalizationSafeRect(zone);
  const values = options?.values ?? {};
  const embeddedAssets = options?.embeddedAssets ?? {};
  const layers = [...zone.layers]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((layer) => {
      const x = bleed + layer.xMm;
      const y = bleed + layer.yMm;
      const transform = `rotate(${layer.rotationDeg} ${x + layer.widthMm / 2} ${y + layer.heightMm / 2})`;
      if (layer.type === "text") {
        const text = values[layer.id] ?? layer.defaultText;
        const anchor =
          layer.align === "center"
            ? "middle"
            : layer.align === "right"
              ? "end"
              : "start";
        const textX =
          layer.align === "center"
            ? x + layer.widthMm / 2
            : layer.align === "right"
              ? x + layer.widthMm
              : x;
        const textY = y + Math.min(layer.heightMm, layer.fontSizeMm);
        return `<text x="${textX}" y="${textY}" font-family="${xml(layer.fontFamily)}" font-size="${layer.fontSizeMm}mm" fill="${xml(layer.color)}" text-anchor="${anchor}" opacity="${layer.opacity}" transform="${transform}">${xml(text)}</text>`;
      }
      const href =
        embeddedAssets[layer.id] ??
        (layer.type === "image" ? layer.sourceUrl : (values[layer.id] ?? ""));
      if (!href) return "";
      const preserve =
        layer.fit === "cover" ? "xMidYMid slice" : "xMidYMid meet";
      return `<image x="${x}" y="${y}" width="${layer.widthMm}" height="${layer.heightMm}" href="${xml(href)}" preserveAspectRatio="${preserve}" opacity="${layer.opacity}" transform="${transform}" />`;
    })
    .join("\n");
  const guides = options?.includeGuides
    ? `<rect x="${bleed}" y="${bleed}" width="${zone.widthMm}" height="${zone.heightMm}" fill="none" stroke="#ff5a5f" stroke-width="0.5"/><rect x="${bleed + safe.x}" y="${bleed + safe.y}" width="${safe.width}" height="${safe.height}" fill="none" stroke="#00a36c" stroke-width="0.5" stroke-dasharray="2 2"/>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${totalWidth}mm" height="${totalHeight}mm" viewBox="0 0 ${totalWidth} ${totalHeight}">\n<metadata>${xml(JSON.stringify({ zoneId: zone.id, zoneName: zone.name, dpi: zone.dpi, trimWidthMm: zone.widthMm, trimHeightMm: zone.heightMm, bleedMm: bleed }))}</metadata>\n<rect width="${totalWidth}" height="${totalHeight}" fill="${xml(zone.backgroundColor ?? "transparent")}"/>\n${layers}\n${guides}\n</svg>`;
}

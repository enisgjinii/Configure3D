import { z } from "zod";

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const optionValue: z.ZodType<unknown> = z.union([
  scalar,
  z.array(scalar),
  z.record(z.string(), scalar),
]);

const condition: z.ZodType<any> = z.lazy(() =>
  z.union([
    z.object({
      kind: z.literal("condition"),
      field: z.string().min(1),
      operator: z.enum([
        "eq",
        "neq",
        "gt",
        "gte",
        "lt",
        "lte",
        "in",
        "not_in",
        "contains",
        "truthy",
        "falsy",
      ]),
      value: z.unknown().optional(),
    }),
    z.object({
      kind: z.literal("group"),
      operator: z.enum(["AND", "OR"]),
      conditions: z.array(condition),
    }),
  ]),
);

const priceExpression: z.ZodType<any> = z.lazy(() =>
  z.union([
    z.object({ type: z.literal("literal"), value: z.number().finite() }),
    z.object({
      type: z.literal("ref"),
      path: z.string().min(1),
      fallback: z.number().finite().optional(),
    }),
    z.object({
      type: z.literal("binary"),
      operator: z.enum(["add", "subtract", "multiply", "divide", "min", "max"]),
      left: priceExpression,
      right: priceExpression,
    }),
    z.object({ type: z.literal("sum"), items: z.array(priceExpression) }),
  ]),
);

const component: z.ZodType<any> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(["component", "variant", "mesh_group", "attachment"]),
    meshRefs: z.array(z.string()),
    configurable: z.boolean(),
    defaultChildId: z.string().nullable().optional(),
    thumbnailUrl: z.string().nullable().optional(),
    sku: z.string().nullable().optional(),
    children: z.array(component),
    metadata: z.record(z.string(), scalar).optional(),
  }),
);

const modelSceneNode: z.ZodType<any> = z.lazy(() =>
  z.object({
    name: z.string(),
    type: z.string(),
    meshRef: z.string().optional(),
    children: z.array(modelSceneNode),
  }),
);

const modelSuggestion = z.object({
  id: z.string().min(1),
  kind: z.enum(["component", "material_slot", "option", "optimization"]),
  title: z.string().min(1),
  detail: z.string().min(1),
  confidence: z.enum(["high", "medium", "low"]),
  meshRefs: z.array(z.string()).optional(),
  materialNames: z.array(z.string()).optional(),
});

export const modelReportSchema = z.object({
  fileSizeBytes: z.number().nonnegative().optional(),
  meshes: z.number().int().nonnegative(),
  materials: z.number().int().nonnegative(),
  triangles: z.number().nonnegative(),
  vertices: z.number().int().nonnegative().optional(),
  textures: z.number().int().nonnegative().optional(),
  animations: z.number().int().nonnegative(),
  animationNames: z.array(z.string()).optional(),
  cameraCount: z.number().int().nonnegative().optional(),
  dimensions: z
    .object({
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
      depth: z.number().nonnegative(),
      unit: z.string().optional(),
    })
    .optional(),
  drawCalls: z.number().int().nonnegative().optional(),
  textureMemoryBytes: z.number().nonnegative().optional(),
  maxTextureSize: z.number().int().nonnegative().optional(),
  hasUv: z.boolean().optional(),
  scene: z.array(modelSceneNode).optional(),
  meshDetails: z
    .array(
      z.object({
        name: z.string().min(1),
        vertices: z.number().int().nonnegative(),
        triangles: z.number().nonnegative(),
        materialNames: z.array(z.string()),
        hasUv: z.boolean(),
        visible: z.boolean(),
      }),
    )
    .optional(),
  materialDetails: z
    .array(
      z.object({
        name: z.string().min(1),
        meshRefs: z.array(z.string()),
        color: z.string().nullable().optional(),
        roughness: z.number().nullable().optional(),
        metalness: z.number().nullable().optional(),
        textureNames: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  textureDetails: z
    .array(
      z.object({
        name: z.string().min(1),
        width: z.number().int().nonnegative().optional(),
        height: z.number().int().nonnegative().optional(),
        estimatedBytes: z.number().nonnegative().optional(),
        roles: z.array(z.string()),
      }),
    )
    .optional(),
  duplicateMaterialGroups: z.array(z.array(z.string())).optional(),
  warnings: z.array(z.string()).optional(),
  suggestions: z.array(modelSuggestion).optional(),
});

const personalizationPlacement = {
  xMm: z.number().finite(),
  yMm: z.number().finite(),
  widthMm: z.number().positive().finite(),
  heightMm: z.number().positive().finite(),
  rotationDeg: z.number().finite(),
  opacity: z.number().min(0).max(1),
  zIndex: z.number().int(),
};

const personalizationLayer = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1),
    type: z.literal("text"),
    label: z.string().min(1),
    ...personalizationPlacement,
    defaultText: z.string(),
    fontFamily: z.string().min(1),
    fontSizeMm: z.number().positive().finite(),
    color: z.string().min(1),
    align: z.enum(["left", "center", "right"]),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("image"),
    label: z.string().min(1),
    ...personalizationPlacement,
    sourceUrl: z.string().min(1),
    shopifyFileId: z.string().nullable().optional(),
    originalFilename: z.string().nullable().optional(),
    fit: z.enum(["contain", "cover"]),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("customer_image"),
    label: z.string().min(1),
    ...personalizationPlacement,
    fit: z.enum(["contain", "cover"]),
    maxFileSizeBytes: z
      .number()
      .int()
      .min(1024)
      .max(10 * 1024 * 1024),
  }),
]);

const personalizationZone = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  widthMm: z.number().positive().finite(),
  heightMm: z.number().positive().finite(),
  bleedMm: z.number().min(0).finite(),
  dpi: z.number().int().min(72).max(1200),
  safeArea: z.object({
    topMm: z.number().min(0).finite(),
    rightMm: z.number().min(0).finite(),
    bottomMm: z.number().min(0).finite(),
    leftMm: z.number().min(0).finite(),
  }),
  targetMeshRefs: z.array(z.string()),
  backgroundColor: z.string().nullable().optional(),
  layers: z.array(personalizationLayer),
});

export const productGraphSchema = z.object({
  schemaVersion: z.literal(1),
  product: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    shopifyProductId: z.string().min(1),
    currency: z.string().min(3),
    unitSystem: z.enum(["metric", "imperial"]),
  }),
  model: z.object({
    sourceUrl: z.string().nullable().optional(),
    originalFilename: z.string().nullable().optional(),
    report: modelReportSchema.nullable().optional(),
  }),
  components: z.array(component),
  materialSlots: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      meshRefs: z.array(z.string()),
      allowedMaterialIds: z.array(z.string()),
      defaultMaterialId: z.string().nullable().optional(),
    }),
  ),
  attributes: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      type: z.enum([
        "color",
        "material",
        "component",
        "dropdown",
        "buttons",
        "image_swatches",
        "text",
        "number",
        "dimensions",
        "checkbox",
        "multi_select",
        "file_upload",
      ]),
      path: z.string().min(1),
      required: z.boolean().optional(),
      defaultValue: optionValue.optional(),
      choices: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
            value: optionValue,
            thumbnailUrl: z.string().nullable().optional(),
            materialId: z.string().nullable().optional(),
            componentId: z.string().nullable().optional(),
            priceHint: z.number().nullable().optional(),
          }),
        )
        .optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      step: z.number().positive().optional(),
      unit: z.string().optional(),
      productionKey: z.string().nullable().optional(),
    }),
  ),
  personalization: z
    .object({
      zones: z.array(personalizationZone),
    })
    .optional(),
  rules: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      enabled: z.boolean(),
      priority: z.number().int(),
      when: condition,
      actions: z.array(
        z.discriminatedUnion("type", [
          z.object({
            type: z.enum(["show", "hide", "enable", "disable", "require"]),
            target: z.string().min(1),
          }),
          z.object({
            type: z.literal("set_value"),
            target: z.string().min(1),
            value: optionValue,
          }),
          z.object({
            type: z.literal("set_material"),
            target: z.string().min(1),
            materialId: z.string().min(1),
          }),
          z.object({
            type: z.literal("set_component"),
            target: z.string().min(1),
            componentId: z.string().min(1),
          }),
          z.object({
            type: z.literal("price_adjustment"),
            amount: z.number().finite(),
            currency: z.string().optional(),
          }),
          z.object({
            type: z.literal("remove_price"),
            target: z.string().optional(),
          }),
        ]),
      ),
    }),
  ),
  pricing: z.object({
    currency: z.string().min(3),
    base: priceExpression,
    rules: z.array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        enabled: z.boolean(),
        when: condition.optional(),
        amount: priceExpression,
        mode: z.enum(["add", "replace", "percentage"]),
      }),
    ),
  }),
  commerce: z.object({
    variantMappings: z.array(
      z.object({
        id: z.string().min(1),
        shopifyVariantId: z.string().min(1),
        sku: z.string().nullable().optional(),
        when: condition,
      }),
    ),
    marketAware: z.boolean(),
    b2bAware: z.boolean(),
  }),
  production: z.object({
    bomRules: z.array(
      z.object({
        id: z.string().min(1),
        sku: z.string().optional(),
        label: z.string().min(1),
        quantity: priceExpression,
        when: condition.optional(),
      }),
    ),
    metadata: z.record(z.string(), scalar),
  }),
  experience: z.object({
    defaultCamera: z.enum(["iso", "front", "side", "top"]),
    explode: z.boolean(),
    dimensions: z.boolean(),
    hotspots: z.boolean(),
    ar: z
      .object({
        enabled: z.boolean(),
        placement: z.literal("floor"),
        scale: z.number().positive().min(0.01).max(100),
        iosUsdzUrl: z.string().url().nullable().optional(),
      })
      .optional(),
  }),
});

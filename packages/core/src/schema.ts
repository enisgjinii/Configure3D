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
    report: z.unknown().nullable().optional(),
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
  }),
});

export type Scalar = string | number | boolean | null;
export type OptionValue = Scalar | Scalar[] | Record<string, Scalar>;

export type ModelSceneNode = {
  name: string;
  type: string;
  meshRef?: string;
  children: ModelSceneNode[];
};

export type ModelMeshReport = {
  name: string;
  vertices: number;
  triangles: number;
  materialNames: string[];
  hasUv: boolean;
  visible: boolean;
};

export type ModelMaterialReport = {
  name: string;
  meshRefs: string[];
  color?: string | null;
  roughness?: number | null;
  metalness?: number | null;
  textureNames?: string[];
};

export type ModelTextureReport = {
  name: string;
  width?: number;
  height?: number;
  estimatedBytes?: number;
  roles: string[];
};

export type ModelAnalysisSuggestion = {
  id: string;
  kind: "component" | "material_slot" | "option" | "optimization";
  title: string;
  detail: string;
  confidence: "high" | "medium" | "low";
  meshRefs?: string[];
  materialNames?: string[];
};

export type ModelReport = {
  fileSizeBytes?: number;
  meshes: number;
  materials: number;
  triangles: number;
  vertices?: number;
  textures?: number;
  animations: number;
  animationNames?: string[];
  cameraCount?: number;
  dimensions?: { width: number; height: number; depth: number; unit?: string };
  drawCalls?: number;
  textureMemoryBytes?: number;
  maxTextureSize?: number;
  hasUv?: boolean;
  scene?: ModelSceneNode[];
  meshDetails?: ModelMeshReport[];
  materialDetails?: ModelMaterialReport[];
  textureDetails?: ModelTextureReport[];
  duplicateMaterialGroups?: string[][];
  warnings?: string[];
  suggestions?: ModelAnalysisSuggestion[];
};

export type PersonalizationPlacement = {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  opacity: number;
  zIndex: number;
};

export type PersonalizationTextLayer = PersonalizationPlacement & {
  id: string;
  type: "text";
  label: string;
  defaultText: string;
  fontFamily: string;
  fontSizeMm: number;
  color: string;
  align: "left" | "center" | "right";
};

export type PersonalizationImageLayer = PersonalizationPlacement & {
  id: string;
  type: "image";
  label: string;
  sourceUrl: string;
  shopifyFileId?: string | null;
  originalFilename?: string | null;
  fit: "contain" | "cover";
};

export type PersonalizationCustomerImageLayer = PersonalizationPlacement & {
  id: string;
  type: "customer_image";
  label: string;
  fit: "contain" | "cover";
  maxFileSizeBytes: number;
};

export type PersonalizationLayer =
  | PersonalizationTextLayer
  | PersonalizationImageLayer
  | PersonalizationCustomerImageLayer;

export type PersonalizationZone = {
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
  targetMeshRefs: string[];
  backgroundColor?: string | null;
  layers: PersonalizationLayer[];
};

export type ComponentNode = {
  id: string;
  name: string;
  kind: "component" | "variant" | "mesh_group" | "attachment";
  meshRefs: string[];
  configurable: boolean;
  defaultChildId?: string | null;
  thumbnailUrl?: string | null;
  sku?: string | null;
  children: ComponentNode[];
  metadata?: Record<string, Scalar>;
};

export type MaterialSlot = {
  id: string;
  name: string;
  meshRefs: string[];
  allowedMaterialIds: string[];
  defaultMaterialId?: string | null;
};

export type AttributeType =
  | "color"
  | "material"
  | "component"
  | "dropdown"
  | "buttons"
  | "image_swatches"
  | "text"
  | "number"
  | "dimensions"
  | "checkbox"
  | "multi_select"
  | "file_upload";

export type AttributeChoice = {
  id: string;
  label: string;
  value: OptionValue;
  thumbnailUrl?: string | null;
  materialId?: string | null;
  componentId?: string | null;
  priceHint?: number | null;
};

export type AttributeDefinition = {
  id: string;
  label: string;
  type: AttributeType;
  path: string;
  required?: boolean;
  defaultValue?: OptionValue;
  choices?: AttributeChoice[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  productionKey?: string | null;
};

export type RuleOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "in"
  | "not_in"
  | "contains"
  | "truthy"
  | "falsy";

export type RuleCondition = {
  kind: "condition";
  field: string;
  operator: RuleOperator;
  value?: unknown;
};

export type RuleGroup = {
  kind: "group";
  operator: "AND" | "OR";
  conditions: Array<RuleCondition | RuleGroup>;
};

export type RuleAction =
  | { type: "show" | "hide" | "enable" | "disable" | "require"; target: string }
  | { type: "set_value"; target: string; value: OptionValue }
  | { type: "set_material"; target: string; materialId: string }
  | { type: "set_component"; target: string; componentId: string }
  | { type: "price_adjustment"; amount: number; currency?: string }
  | { type: "remove_price"; target?: string };

export type ProductRule = {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  when: RuleGroup;
  actions: RuleAction[];
};

export type PriceExpression =
  | { type: "literal"; value: number }
  | { type: "ref"; path: string; fallback?: number }
  | {
      type: "binary";
      operator: "add" | "subtract" | "multiply" | "divide" | "min" | "max";
      left: PriceExpression;
      right: PriceExpression;
    }
  | { type: "sum"; items: PriceExpression[] };

export type PricingRule = {
  id: string;
  name: string;
  enabled: boolean;
  when?: RuleGroup;
  amount: PriceExpression;
  mode: "add" | "replace" | "percentage";
};

export type PricingModel = {
  currency: string;
  base: PriceExpression;
  rules: PricingRule[];
};

export type VariantMapping = {
  id: string;
  shopifyVariantId: string;
  sku?: string | null;
  when: RuleGroup;
};

export type ProductGraph = {
  schemaVersion: 1;
  product: {
    id: string;
    name: string;
    shopifyProductId: string;
    currency: string;
    unitSystem: "metric" | "imperial";
  };
  model: {
    sourceUrl?: string | null;
    originalFilename?: string | null;
    report?: ModelReport | null;
  };
  components: ComponentNode[];
  materialSlots: MaterialSlot[];
  attributes: AttributeDefinition[];
  rules: ProductRule[];
  pricing: PricingModel;
  commerce: {
    variantMappings: VariantMapping[];
    marketAware: boolean;
    b2bAware: boolean;
  };
  personalization?: {
    zones: PersonalizationZone[];
  };
  production: {
    bomRules: Array<{
      id: string;
      sku?: string;
      label: string;
      quantity: PriceExpression;
      when?: RuleGroup;
    }>;
    metadata: Record<string, Scalar>;
  };
  experience: {
    defaultCamera: "iso" | "front" | "side" | "top";
    explode: boolean;
    dimensions: boolean;
    hotspots: boolean;
    ar?: {
      enabled: boolean;
      placement: "floor";
      scale: number;
      iosUsdzUrl?: string | null;
    };
  };
};

export type ConfigurationState = {
  attributes: Record<string, unknown>;
  components: Record<string, string | null>;
  materials: Record<string, string | null>;
  dimensions: Record<string, number>;
  visibility: Record<string, boolean>;
  quantities: Record<string, number>;
};

export type RuleEffects = {
  visible: Record<string, boolean>;
  enabled: Record<string, boolean>;
  required: string[];
  values: Record<string, unknown>;
  materials: Record<string, string>;
  components: Record<string, string>;
  priceAdjustments: number[];
};

export type PricingResult = {
  currency: string;
  base: number;
  adjustments: Array<{ source: string; amount: number }>;
  total: number;
};

export type QaIssue = {
  id: string;
  severity: "info" | "warning" | "error";
  area:
    | "model"
    | "components"
    | "materials"
    | "options"
    | "rules"
    | "pricing"
    | "commerce"
    | "production"
    | "personalization";
  message: string;
  fix?: string;
};

export type QaReport = {
  valid: boolean;
  score: number;
  issues: QaIssue[];
  checkedAt: string;
};

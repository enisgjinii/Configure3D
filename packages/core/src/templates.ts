import type { AttributeDefinition, ProductGraph } from "./types";

export type ConfiguratorTemplateId =
  | "apparel"
  | "furniture"
  | "pergola"
  | "cabinets"
  | "doors"
  | "signage"
  | "packaging"
  | "configurable-kit";

export type ConfiguratorTemplate = {
  id: ConfiguratorTemplateId;
  name: string;
  category: string;
  description: string;
  bestFor: string;
  options: Array<{
    key: string;
    label: string;
    type: AttributeDefinition["type"];
    required?: boolean;
    choices?: string[];
    defaultValue?: string | number | boolean;
  }>;
};

export const CONFIGURATOR_TEMPLATES: ConfiguratorTemplate[] = [
  {
    id: "apparel",
    name: "Apparel",
    category: "Fashion & uniforms",
    description:
      "A clean starting point for jerseys, uniforms, shirts, and customizable clothing.",
    bestFor: "Sportswear, uniforms, team kits, branded apparel",
    options: [
      {
        key: "size",
        label: "Size",
        type: "buttons",
        required: true,
        choices: ["S", "M", "L", "XL"],
      },
      {
        key: "base-color",
        label: "Base color",
        type: "color",
        required: true,
        choices: ["Black", "White", "Navy"],
      },
      {
        key: "fit",
        label: "Fit",
        type: "buttons",
        choices: ["Regular", "Slim", "Relaxed"],
      },
      { key: "player-name", label: "Custom name", type: "text" },
    ],
  },
  {
    id: "furniture",
    name: "Furniture",
    category: "Home & interiors",
    description:
      "Starter controls for configurable seating, tables, storage, and made-to-order furniture.",
    bestFor: "Sofas, tables, chairs, shelves, modular furniture",
    options: [
      {
        key: "finish",
        label: "Finish",
        type: "material",
        required: true,
        choices: ["Natural", "Dark", "Light"],
      },
      {
        key: "width",
        label: "Width",
        type: "buttons",
        required: true,
        choices: ["Small", "Medium", "Large"],
      },
      {
        key: "leg-style",
        label: "Leg style",
        type: "buttons",
        choices: ["Standard", "Slim", "Statement"],
      },
      { key: "add-on", label: "Add-on", type: "checkbox", defaultValue: false },
    ],
  },
  {
    id: "pergola",
    name: "Pergola",
    category: "Outdoor living",
    description:
      "A merchant-friendly base for motorized pergolas and outdoor structures.",
    bestFor: "Pergolas, awnings, outdoor rooms, louvered roofs",
    options: [
      {
        key: "width",
        label: "Width",
        type: "buttons",
        required: true,
        choices: ["3 m", "4 m", "5 m"],
      },
      {
        key: "depth",
        label: "Depth",
        type: "buttons",
        required: true,
        choices: ["3 m", "4 m", "5 m"],
      },
      {
        key: "roof-system",
        label: "Roof system",
        type: "buttons",
        required: true,
        choices: ["Louvered", "Fixed", "Retractable"],
      },
      {
        key: "frame-finish",
        label: "Frame finish",
        type: "color",
        choices: ["Anthracite", "White", "Black"],
      },
      {
        key: "led-lighting",
        label: "LED lighting",
        type: "checkbox",
        defaultValue: false,
      },
    ],
  },
  {
    id: "cabinets",
    name: "Cabinets",
    category: "Interiors",
    description:
      "Starter choices for cabinetry, wardrobes, kitchens, and modular storage.",
    bestFor: "Kitchen cabinets, wardrobes, storage systems",
    options: [
      {
        key: "width",
        label: "Width",
        type: "buttons",
        required: true,
        choices: ["600 mm", "800 mm", "1000 mm"],
      },
      {
        key: "height",
        label: "Height",
        type: "buttons",
        required: true,
        choices: ["Standard", "Tall", "Custom"],
      },
      {
        key: "door-finish",
        label: "Door finish",
        type: "material",
        required: true,
        choices: ["Matte", "Gloss", "Wood"],
      },
      {
        key: "handle",
        label: "Handle style",
        type: "buttons",
        choices: ["Handleless", "Bar", "Knob"],
      },
    ],
  },
  {
    id: "doors",
    name: "Doors",
    category: "Building products",
    description:
      "A base for entrance, sliding, glass, and made-to-measure door configurators.",
    bestFor: "Entrance doors, glass doors, sliding systems",
    options: [
      {
        key: "width",
        label: "Width",
        type: "buttons",
        required: true,
        choices: ["900 mm", "1000 mm", "1200 mm"],
      },
      {
        key: "height",
        label: "Height",
        type: "buttons",
        required: true,
        choices: ["2100 mm", "2300 mm", "2500 mm"],
      },
      {
        key: "finish",
        label: "Finish",
        type: "color",
        required: true,
        choices: ["Black", "Anthracite", "White"],
      },
      {
        key: "opening",
        label: "Opening direction",
        type: "buttons",
        choices: ["Left", "Right"],
      },
    ],
  },
  {
    id: "signage",
    name: "Signage",
    category: "Print & display",
    description:
      "A simple starting point for signs, lightboxes, plaques, and branded display products.",
    bestFor: "Lightboxes, signs, plaques, illuminated branding",
    options: [
      {
        key: "size",
        label: "Size",
        type: "buttons",
        required: true,
        choices: ["Small", "Medium", "Large"],
      },
      {
        key: "face-color",
        label: "Face color",
        type: "color",
        choices: ["White", "Black", "Custom"],
      },
      {
        key: "lighting",
        label: "Lighting",
        type: "buttons",
        choices: ["None", "Warm", "Cool"],
      },
      { key: "custom-text", label: "Custom text", type: "text" },
    ],
  },
  {
    id: "packaging",
    name: "Packaging",
    category: "Packaging",
    description:
      "Starter choices for boxes, bags, sleeves, and branded packaging products.",
    bestFor: "Boxes, bags, sleeves, product packaging",
    options: [
      {
        key: "size",
        label: "Size",
        type: "buttons",
        required: true,
        choices: ["Small", "Medium", "Large"],
      },
      {
        key: "material",
        label: "Material",
        type: "material",
        required: true,
        choices: ["Cardboard", "Kraft", "Premium"],
      },
      {
        key: "print-finish",
        label: "Print finish",
        type: "buttons",
        choices: ["Matte", "Gloss", "Foil"],
      },
      { key: "custom-message", label: "Custom message", type: "text" },
    ],
  },
  {
    id: "configurable-kit",
    name: "Configurable kit",
    category: "General purpose",
    description:
      "A flexible base for bundles, equipment kits, accessories, and multi-part products.",
    bestFor: "Bundles, equipment kits, modular systems, add-on products",
    options: [
      {
        key: "package",
        label: "Package",
        type: "buttons",
        required: true,
        choices: ["Essential", "Plus", "Complete"],
      },
      {
        key: "finish",
        label: "Finish",
        type: "color",
        choices: ["Black", "White", "Custom"],
      },
      {
        key: "extra-module",
        label: "Extra module",
        type: "checkbox",
        defaultValue: false,
      },
    ],
  },
];

export function getConfiguratorTemplate(id: string) {
  return CONFIGURATOR_TEMPLATES.find((template) => template.id === id) ?? null;
}

function slug(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "choice"
  );
}

export function applyConfiguratorTemplateDefinition(
  graph: ProductGraph,
  template: ConfiguratorTemplate,
) {
  const next = structuredClone(graph);
  const existingPaths = new Set(
    next.attributes.map((attribute) => attribute.path),
  );
  const added: string[] = [];
  const skipped: string[] = [];

  for (const option of template.options) {
    const path = `attributes.${option.key}`;
    if (existingPaths.has(path)) {
      skipped.push(option.label);
      continue;
    }
    const choiceValues = option.choices?.map((label, index) => ({
      id: `template-${template.id}-${option.key}-${index + 1}`,
      label,
      value: slug(label),
    }));
    next.attributes.push({
      id: `template-${template.id}-${option.key}`,
      label: option.label,
      type: option.type,
      path,
      required: option.required ?? false,
      ...(choiceValues?.length
        ? { choices: choiceValues, defaultValue: choiceValues[0].value }
        : option.defaultValue !== undefined
          ? { defaultValue: option.defaultValue }
          : {}),
    });
    existingPaths.add(path);
    added.push(option.label);
  }

  next.production.metadata.configure3dTemplate = template.id;
  return { graph: next, template, added, skipped };
}

export function applyConfiguratorTemplate(
  graph: ProductGraph,
  templateId: string,
) {
  const template = getConfiguratorTemplate(templateId);
  if (!template) throw new Error("Configurator template not found.");
  return applyConfiguratorTemplateDefinition(graph, template);
}

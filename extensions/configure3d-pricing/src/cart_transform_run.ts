import type {
  CartTransformRunInput,
  CartTransformRunResult,
} from "../generated/api";
import {
  evaluateCommerceSnapshot,
  type CommerceSnapshot,
} from "@configure3d/core/commerce";
import type { ConfigurationState } from "@configure3d/core/types";

type FunctionConfiguration = {
  feeVariantId?: string;
};

type MarkerPayload = {
  version?: number;
  state?: Partial<ConfigurationState> & {
    personalization?: Record<string, string>;
  };
  attributes?: Record<string, unknown>;
  components?: Record<string, string | null>;
  materials?: Record<string, string | null>;
  dimensions?: Record<string, number>;
  quantities?: Record<string, number>;
  personalization?: Record<string, string>;
  selection?: Record<
    string,
    { visible?: boolean; color?: string | null; finish?: string | null }
  >;
};

function money(value: string | null | undefined) {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseMarker(value: string | null | undefined): MarkerPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function stateFromMarker(marker: MarkerPayload): ConfigurationState {
  const visibility = { ...(marker.state?.visibility ?? {}) };
  const materials = { ...(marker.state?.materials ?? marker.materials ?? {}) };
  Object.entries(marker.selection ?? {}).forEach(([name, selection]) => {
    if (typeof selection?.visible === "boolean")
      visibility[name] = selection.visible;
    if (!materials[name] && selection?.finish)
      materials[name] = selection.finish;
  });
  return {
    attributes: marker.state?.attributes ?? marker.attributes ?? {},
    components: marker.state?.components ?? marker.components ?? {},
    materials,
    dimensions: marker.state?.dimensions ?? marker.dimensions ?? {},
    visibility,
    quantities: marker.state?.quantities ?? marker.quantities ?? {},
  };
}

function authoritativePrice(
  snapshot: unknown,
  marker: MarkerPayload,
): { base: number; extra: number } | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  try {
    const result = evaluateCommerceSnapshot(
      snapshot as CommerceSnapshot,
      stateFromMarker(marker),
    );
    if (!Number.isFinite(result.base) || !Number.isFinite(result.extra))
      return null;
    return {
      base: Math.max(0, result.lineBase ?? result.base),
      extra: Math.max(0, result.extra),
    };
  } catch {
    return null;
  }
}

export function cartTransformRun(
  input: CartTransformRunInput,
): CartTransformRunResult {
  const configuration = (input.cartTransform?.configuration?.jsonValue ??
    {}) as FunctionConfiguration;
  const feeVariantId = configuration.feeVariantId;
  if (!feeVariantId) return { operations: [] };

  const operations = input.cart.lines.flatMap((line) => {
    const marker = parseMarker(line.configure3dMarker?.value);
    if (!marker) return [];
    if (line.merchandise.__typename !== "ProductVariant") return [];

    const snapshot = line.merchandise.product?.commerceSnapshot?.jsonValue;
    const authoritative = authoritativePrice(snapshot, marker);
    const legacyBase = money(line.configure3dBase?.value);
    const legacyExtra = money(line.configure3dExtra?.value);
    const base = authoritative?.base ?? legacyBase;
    const extra = authoritative?.extra ?? legacyExtra;
    const presentmentRate = Number(input.presentmentCurrencyRate ?? 1);
    if (
      base === null ||
      extra === null ||
      !Number.isFinite(presentmentRate) ||
      presentmentRate <= 0
    )
      return [];

    const presentmentBase = base * presentmentRate;
    const presentmentExtra = extra * presentmentRate;
    const expandedCartItems: any[] = [
      {
        merchandiseId: line.merchandise.id,
        quantity: line.quantity,
        price: {
          adjustment: {
            fixedPricePerUnit: { amount: presentmentBase.toFixed(2) },
          },
        },
      },
    ];
    if (presentmentExtra > 0) {
      expandedCartItems.push({
        merchandiseId: feeVariantId,
        quantity: line.quantity,
        price: {
          adjustment: {
            fixedPricePerUnit: { amount: presentmentExtra.toFixed(2) },
          },
        },
        attributes: [{ key: "_Configure3DComponent", value: "pricing" }],
      });
    }

    return [
      {
        lineExpand: {
          cartLineId: line.id,
          title: line.merchandise.title,
          expandedCartItems,
        },
      },
    ];
  });

  return { operations };
}

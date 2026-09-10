import type {
  CartTransformRunInput,
  CartTransformRunResult,
} from "../generated/api";

type FunctionConfiguration = {
  feeVariantId?: string;
};

function money(value: string | null | undefined) {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function cartTransformRun(input: CartTransformRunInput): CartTransformRunResult {
  const configuration = (input.cartTransform?.configuration?.jsonValue ?? {}) as FunctionConfiguration;
  const feeVariantId = configuration.feeVariantId;
  if (!feeVariantId) return { operations: [] };

  const operations = input.cart.lines.flatMap((line) => {
    if (!line.configure3dMarker?.value) return [];
    if (line.merchandise.__typename !== "ProductVariant") return [];

    const base = money(line.configure3dBase?.value);
    const extra = money(line.configure3dExtra?.value);
    const presentmentRate = Number(input.presentmentCurrencyRate ?? 1);
    if (base === null || extra === null || !Number.isFinite(presentmentRate) || presentmentRate <= 0) return [];
    const presentmentBase = base * presentmentRate;
    const presentmentExtra = extra * presentmentRate;

    return [
      {
        lineExpand: {
          cartLineId: line.id,
          title: line.merchandise.title,
          expandedCartItems: [
            {
              merchandiseId: line.merchandise.id,
              quantity: 1,
              price: {
                adjustment: {
                  fixedPricePerUnit: {
                    amount: presentmentBase.toFixed(2),
                  },
                },
              },
            },
            {
              merchandiseId: feeVariantId,
              quantity: 1,
              price: {
                adjustment: {
                  fixedPricePerUnit: {
                    amount: presentmentExtra.toFixed(2),
                  },
                },
              },
              attributes: [
                {
                  key: "_Configure3DComponent",
                  value: "pricing",
                },
              ],
            },
          ],
        },
      },
    ];
  });

  return { operations };
}

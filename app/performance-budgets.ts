export const PERFORMANCE_BUDGETS = {
  serverLoaderMs: 500,
  shopifyApiMs: 500,
  databaseMs: 250,
  spaNavigationMs: 300,
  threeChunkTransferBytes: 200 * 1024,
  modelIdealBytes: 5 * 1024 * 1024,
  modelMaximumBytes: 15 * 1024 * 1024,
  modelIdealTriangles: 200_000,
  modelMaximumTriangles: 500_000,
} as const;

export type PerformanceBudgetKey = keyof typeof PERFORMANCE_BUDGETS;

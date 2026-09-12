export const ADMIN_AUTH_TIMEOUT_MS = 12_000;

export async function withAdminAuthDeadline<T>(
  operation: Promise<T>,
  timeoutMs = ADMIN_AUTH_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Response(
              "Configure3D could not verify the Shopify admin session in time. Reload the app and try again.",
              {
                status: 503,
                statusText: "Shopify admin authentication timed out",
                headers: { "Cache-Control": "no-store" },
              },
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

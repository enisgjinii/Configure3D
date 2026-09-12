export const LAST_SAFE_ROUTE_KEY = "configure3d:last-safe-route:v1";
export const RECOVERY_EVENTS_KEY = "configure3d:recovery-events:v1";

export type RecoveryCategory =
  | "permission"
  | "not_found"
  | "request"
  | "throttled"
  | "unavailable"
  | "unexpected";

export type RecoveryDescriptor = {
  category: RecoveryCategory;
  code: string;
  label: string;
  title: string;
  summary: string;
  nextStep: string;
  retryable: boolean;
  autoRetry: boolean;
};

export type SafeRoute = {
  path: string;
  label: string;
  at: number;
};

export type RecoveryEvent = {
  referenceId: string;
  code: string;
  path: string;
  status?: number;
  action:
    "shown" | "auto_retry" | "retry" | "safe_route" | "copy" | "recovered";
  at: number;
};

export function classifyRecoveryError(status?: number): RecoveryDescriptor {
  if (status === 401 || status === 403) {
    return {
      category: "permission",
      code: `C3D-ACCESS-${status}`,
      label: "Access needs attention",
      title: "This section could not be opened",
      summary:
        "Your Shopify session is still available, but this Configure3D request was not authorized.",
      nextStep:
        "Return to a safe page and confirm that your team role or Shopify session still has access.",
      retryable: status === 401,
      autoRetry: false,
    };
  }
  if (status === 404) {
    return {
      category: "not_found",
      code: "C3D-NOT-FOUND-404",
      label: "Item not available",
      title: "We could not find this Configure3D item",
      summary:
        "The page is available, but the requested product, version, quote, or resource is no longer at this address.",
      nextStep: "Return to the related list and open the item again.",
      retryable: false,
      autoRetry: false,
    };
  }
  if (status === 400 || status === 409 || status === 422) {
    return {
      category: "request",
      code: `C3D-REQUEST-${status}`,
      label: "Request needs attention",
      title: "Configure3D could not complete this request",
      summary:
        "The app is still available, but this action conflicts with the current product or workflow state.",
      nextStep:
        "Return to the previous safe page, review the current state, then try the action again.",
      retryable: status === 409,
      autoRetry: false,
    };
  }
  if (status === 429) {
    return {
      category: "throttled",
      code: "C3D-RATE-429",
      label: "Temporarily busy",
      title: "Configure3D is handling too many requests",
      summary:
        "Nothing has been deleted. The request can usually succeed after a short wait.",
      nextStep: "We will retry once automatically, or you can retry manually.",
      retryable: true,
      autoRetry: true,
    };
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      category: "unavailable",
      code: `C3D-SERVICE-${status}`,
      label: "Service temporarily unavailable",
      title: "A Configure3D service did not respond in time",
      summary:
        "Your Shopify admin is still available. This looks temporary and previously saved data remains available.",
      nextStep: "We will retry once automatically, or you can open Health.",
      retryable: true,
      autoRetry: true,
    };
  }
  return {
    category: "unexpected",
    code: `C3D-APP-${status && status >= 500 ? status : "UNEXPECTED"}`,
    label: "Recoverable app error",
    title: "Configure3D could not load this section",
    summary:
      "Your Shopify admin is still available. Configure3D could not finish this request.",
    nextStep:
      "Retry this view. If it happens again, open Health or copy the diagnostics below.",
    retryable: true,
    autoRetry: false,
  };
}

export function routeRecoveryContext(pathname: string): {
  area: string;
  fallbackPath: string;
  fallbackLabel: string;
} {
  if (pathname.startsWith("/app/products/")) {
    return {
      area: "Product workspace",
      fallbackPath: "/app/products",
      fallbackLabel: "Back to products",
    };
  }
  if (pathname.startsWith("/app/products")) {
    return {
      area: "Products",
      fallbackPath: "/app",
      fallbackLabel: "Open Studio",
    };
  }
  if (pathname.startsWith("/app/billing")) {
    return {
      area: "Billing",
      fallbackPath: "/app/settings",
      fallbackLabel: "Open settings",
    };
  }
  if (pathname.startsWith("/app/library")) {
    return {
      area: "Organization library",
      fallbackPath: "/app/templates",
      fallbackLabel: "Open templates",
    };
  }
  if (pathname.startsWith("/app/approvals")) {
    return {
      area: "Approvals",
      fallbackPath: "/app/products",
      fallbackLabel: "Back to products",
    };
  }
  if (pathname.startsWith("/app/developers")) {
    return {
      area: "Developer platform",
      fallbackPath: "/app/health",
      fallbackLabel: "Open Health",
    };
  }
  if (pathname.startsWith("/app/team")) {
    return {
      area: "Team & permissions",
      fallbackPath: "/app/settings",
      fallbackLabel: "Open settings",
    };
  }
  if (pathname.startsWith("/app/templates")) {
    return {
      area: "Templates",
      fallbackPath: "/app/products",
      fallbackLabel: "Back to products",
    };
  }
  if (pathname.startsWith("/app/production")) {
    return {
      area: "Production",
      fallbackPath: "/app/products",
      fallbackLabel: "Back to products",
    };
  }
  if (pathname.startsWith("/app/models")) {
    return {
      area: "Models",
      fallbackPath: "/app",
      fallbackLabel: "Open Studio",
    };
  }
  if (pathname.startsWith("/app/materials")) {
    return {
      area: "Materials",
      fallbackPath: "/app",
      fallbackLabel: "Open Studio",
    };
  }
  if (pathname.startsWith("/app/analytics")) {
    return {
      area: "Analytics",
      fallbackPath: "/app",
      fallbackLabel: "Open Studio",
    };
  }
  if (pathname.startsWith("/app/performance")) {
    return {
      area: "Performance",
      fallbackPath: "/app/health",
      fallbackLabel: "Open Health",
    };
  }
  if (pathname.startsWith("/app/health")) {
    return {
      area: "Health",
      fallbackPath: "/app",
      fallbackLabel: "Open Studio",
    };
  }
  return {
    area: "Configure3D",
    fallbackPath: "/app",
    fallbackLabel: "Open Studio",
  };
}

export function sanitizeDiagnosticMessage(value: unknown): string {
  const raw =
    typeof value === "string" ? value : String(value ?? "Unknown error");
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/\bc3d_live_[A-Za-z0-9_-]+\b/g, "c3d_live_[redacted]")
    .replace(/\bshp(?:at|ca|pa|ss)_[A-Za-z0-9_-]+\b/gi, "shopify_[redacted]")
    .replace(/([?&](?:token|secret|password|key)=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\b(?:token|secret|password)\s*[:=]\s*[^\s,;]+/gi, (match) => {
      const separator = match.includes(":") ? ":" : "=";
      return `${match.split(separator)[0]}${separator}[redacted]`;
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

export function readableErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (typeof record.data === "string")
      return sanitizeDiagnosticMessage(record.data);
    if (record.data && typeof record.data === "object") {
      const data = record.data as Record<string, unknown>;
      if (typeof data.message === "string")
        return sanitizeDiagnosticMessage(data.message);
    }
    if (typeof record.statusText === "string" && record.statusText) {
      return sanitizeDiagnosticMessage(record.statusText);
    }
    if (typeof record.message === "string" && record.message) {
      return sanitizeDiagnosticMessage(record.message);
    }
  }
  return "Unexpected Server Error";
}

export function createRecoveryReference(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `c3d_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  }
  return `c3d_${Date.now().toString(36)}`;
}

export function recordRecoveryEvent(event: RecoveryEvent): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const existing = JSON.parse(
      sessionStorage.getItem(RECOVERY_EVENTS_KEY) ?? "[]",
    ) as RecoveryEvent[];
    sessionStorage.setItem(
      RECOVERY_EVENTS_KEY,
      JSON.stringify([...existing, event].slice(-20)),
    );
  } catch {
    // Recovery telemetry is best-effort and never blocks recovery itself.
  }
}

export function markRecoverySuccess(path: string): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const existing = JSON.parse(
      sessionStorage.getItem(RECOVERY_EVENTS_KEY) ?? "[]",
    ) as RecoveryEvent[];
    const last = existing.at(-1);
    if (
      !last ||
      last.action === "recovered" ||
      Date.now() - last.at > 5 * 60_000
    ) {
      return;
    }
    recordRecoveryEvent({
      referenceId: last.referenceId,
      code: last.code,
      path,
      status: last.status,
      action: "recovered",
      at: Date.now(),
    });
  } catch {
    // Recovery success tracking is best-effort.
  }
}

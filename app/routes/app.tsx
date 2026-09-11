import { useEffect, useRef, useState } from "react";
import type { HeadersFunction } from "react-router";
import {
  isRouteErrorResponse,
  Outlet,
  PrefetchPageLinks,
  useLoaderData,
  useLocation,
  useNavigation,
  useRouteError,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import "../admin-resource.css";

const NAV_ITEMS = [
  ["/app/onboarding", "Get Started"],
  ["/app", "Studio"],
  ["/app/products", "Products"],
  ["/app/models", "Models"],
  ["/app/materials", "Materials"],
  ["/app/configurations", "Configurations"],
  ["/app/analytics", "Analytics"],
  ["/app/quotes", "Quotes"],
  ["/app/production", "Production"],
  ["/app/activity", "Activity"],
  ["/app/health", "Health"],
  ["/app/performance", "Performance"],
  ["/app/roadmap", "Roadmap"],
  ["/app/billing", "Billing"],
  ["/app/settings", "Settings"],
] as const;

export const loader = async () => {
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export const shouldRevalidate = () => false;

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const location = useLocation();
  const navigating = navigation.state !== "idle";
  const navigationStartedAt = useRef<number | null>(null);
  const [prefetchPage, setPrefetchPage] = useState<string | null>(null);
  const [showPending, setShowPending] = useState(false);

  useEffect(() => {
    if (!navigating) {
      setShowPending(false);
      return;
    }
    const timeout = window.setTimeout(() => setShowPending(true), 140);
    return () => window.clearTimeout(timeout);
  }, [navigating]);

  useEffect(() => {
    if (navigating && navigationStartedAt.current === null) {
      navigationStartedAt.current = performance.now();
      return;
    }
    if (!navigating && navigationStartedAt.current !== null) {
      const duration = performance.now() - navigationStartedAt.current;
      navigationStartedAt.current = null;
      try {
        const key = "configure3d:route-timings";
        const existing = JSON.parse(
          sessionStorage.getItem(key) ?? "[]",
        ) as Array<{
          path: string;
          duration: number;
          at: number;
        }>;
        const next = [
          ...existing,
          {
            path: `${location.pathname}${location.search}`,
            duration,
            at: Date.now(),
          },
        ].slice(-30);
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Navigation metrics are best-effort and never block the app.
      }
    }
  }, [location.pathname, location.search, navigating]);

  useEffect(() => {
    const prefetchFromEvent = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("s-link");
      const href = link?.getAttribute("href");
      if (href?.startsWith("/app")) setPrefetchPage(href);
    };
    document.addEventListener("pointerover", prefetchFromEvent, {
      passive: true,
    });
    document.addEventListener("focusin", prefetchFromEvent);
    return () => {
      document.removeEventListener("pointerover", prefetchFromEvent);
      document.removeEventListener("focusin", prefetchFromEvent);
    };
  }, []);

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        {NAV_ITEMS.map(([href, label]) => (
          <s-link key={href} href={href}>
            {label}
          </s-link>
        ))}
      </s-app-nav>
      {prefetchPage && <PrefetchPageLinks page={prefetchPage} />}
      <div
        className={`c3d-route-progress${navigating ? " is-active" : ""}`}
        aria-hidden="true"
      >
        <span />
      </div>
      {showPending && (
        <div className="c3d-route-pending" role="status" aria-live="polite">
          <span className="c3d-route-pending-dot" />
          Loading workspace…
        </div>
      )}
      <div className="c3d-app-route" aria-busy={navigating}>
        <Outlet />
      </div>
    </AppProvider>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? typeof error.data === "string"
      ? error.data
      : error.statusText || `Request failed (${error.status})`
    : error instanceof Error
      ? error.message
      : "Configure3D could not load this workspace.";

  return (
    <div className="c3d-root-error" role="alert">
      <div className="c3d-root-error-card">
        <div className="c3d-root-error-mark">!</div>
        <div className="c3d-resource-eyebrow">Recoverable app error</div>
        <h1>Configure3D hit a problem</h1>
        <p>
          The Shopify admin is still available. Retry this view or jump to a
          safe Configure3D section.
        </p>
        <code>{message}</code>
        <div className="c3d-root-error-actions">
          <button type="button" onClick={() => window.location.reload()}>
            Retry current view
          </button>
          <a href="/app">Studio</a>
          <a href="/app/health">Health</a>
        </div>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);

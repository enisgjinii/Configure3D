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
import { animate } from "framer-motion/dom/mini";
import "../admin-resource.css";

const IDLE_PREFETCH_PAGES = [
  "/app/onboarding",
  "/app/products",
  "/app/templates",
  "/app/developers",
  "/app/team",
  "/app/approvals",
  "/app/library",
  "/app/analytics",
  "/app/configurations",
  "/app/production",
  "/app/health",
  "/app/performance",
] as const;

const NAV_ITEMS = [
  ["/app/onboarding", "Get Started"],
  ["/app", "Studio"],
  ["/app/products", "Products"],
  ["/app/templates", "Templates"],
  ["/app/developers", "Developers"],
  ["/app/team", "Team"],
  ["/app/approvals", "Approvals"],
  ["/app/library", "Organization Library"],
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
  const routeMotionRef = useRef<HTMLDivElement | null>(null);
  const pendingMotionRef = useRef<HTMLDivElement | null>(null);
  const navigationStartedAt = useRef<number | null>(null);
  const navigationTargetRef = useRef<string | null>(null);
  const navigationPrefetchedRef = useRef(false);
  const prefetchedPagesRef = useRef(new Set<string>());
  const [prefetchPages, setPrefetchPages] = useState<string[]>([]);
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
    const isGetNavigation =
      navigation.state === "loading" &&
      !navigation.formMethod &&
      navigation.location;
    if (isGetNavigation && navigationStartedAt.current === null) {
      navigationStartedAt.current = performance.now();
      navigationTargetRef.current = `${navigation.location!.pathname}${navigation.location!.search}`;
      navigationPrefetchedRef.current = prefetchedPagesRef.current.has(
        navigation.location!.pathname,
      );
      return;
    }
    if (!navigating && navigationStartedAt.current !== null) {
      const startedAt = navigationStartedAt.current;
      const target = navigationTargetRef.current;
      navigationStartedAt.current = null;
      const wasPrefetched = navigationPrefetchedRef.current;
      navigationTargetRef.current = null;
      navigationPrefetchedRef.current = false;
      window.requestAnimationFrame(() => {
        const duration = performance.now() - startedAt;
        if (!target || duration > 10_000) return;
        try {
          const key = "configure3d:route-timings:v2";
          const now = Date.now();
          const existing = (
            JSON.parse(sessionStorage.getItem(key) ?? "[]") as Array<{
              path: string;
              duration: number;
              at: number;
            }>
          ).filter((entry) => now - entry.at < 15 * 60_000);
          const next = [
            ...existing,
            { path: target, duration, at: now, prefetched: wasPrefetched },
          ].slice(-20);
          sessionStorage.setItem(key, JSON.stringify(next));
        } catch {
          // Navigation metrics are best-effort and never block the app.
        }
      });
    }
  }, [
    navigation.formMethod,
    navigation.location,
    navigation.state,
    navigating,
  ]);

  useEffect(() => {
    const node = routeMotionRef.current;
    if (!node) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduceMotion) {
      node.style.opacity = "1";
      node.style.transform = "none";
      return;
    }
    const controls = animate(
      node,
      {
        opacity: [0, 1],
        transform: ["translateY(4px)", "translateY(0px)"],
      },
      { duration: 0.16, ease: [0.2, 0, 0, 1] },
    );
    return () => controls.stop();
  }, [location.pathname]);

  useEffect(() => {
    const node = pendingMotionRef.current;
    if (!showPending || !node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const controls = animate(
      node,
      {
        opacity: [0, 1],
        transform: ["translateY(-3px)", "translateY(0px)"],
      },
      { duration: 0.12, ease: "easeOut" },
    );
    return () => controls.stop();
  }, [showPending]);

  useEffect(() => {
    const prefetchFromEvent = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("s-link, a[href]");
      const href = link?.getAttribute("href");
      if (href?.startsWith("/app")) {
        const normalized = href.split("?")[0] || href;
        prefetchedPagesRef.current.add(normalized);
        setPrefetchPages((current) =>
          current.includes(href) ? current : [...current, href].slice(-10),
        );
      }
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

  useEffect(() => {
    const warm = () => {
      const connection = (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection;
      if (connection?.saveData || connection?.effectiveType?.includes("2g")) {
        return;
      }
      for (const page of IDLE_PREFETCH_PAGES) {
        prefetchedPagesRef.current.add(page);
      }
      setPrefetchPages((current) =>
        [...new Set([...current, ...IDLE_PREFETCH_PAGES])].slice(-10),
      );
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      const id = idleWindow.requestIdleCallback(warm, { timeout: 1800 });
      return () => idleWindow.cancelIdleCallback?.(id);
    }
    const timeout = window.setTimeout(warm, 900);
    return () => window.clearTimeout(timeout);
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
      {prefetchPages.map((page) => (
        <PrefetchPageLinks key={page} page={page} />
      ))}
      <div
        className={`c3d-route-progress${navigating ? " is-active" : ""}`}
        aria-hidden="true"
      >
        <span />
      </div>
      {showPending && (
        <div
          ref={pendingMotionRef}
          className="c3d-route-pending"
          role="status"
          aria-live="polite"
        >
          <span className="c3d-route-pending-dot" />
          Loading workspace…
        </div>
      )}
      <div className="c3d-app-route" aria-busy={navigating}>
        <div ref={routeMotionRef} className="c3d-route-motion">
          <Outlet />
        </div>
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

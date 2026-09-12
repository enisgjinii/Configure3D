import { useEffect, useRef, useState } from "react";
import type { HeadersFunction } from "react-router";
import {
  Outlet,
  PrefetchPageLinks,
  useLoaderData,
  useLocation,
  useNavigation,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { animate } from "framer-motion/dom/mini";
import { AppRecoveryBoundary } from "../components/AppRecoveryBoundary";
import {
  LAST_SAFE_ROUTE_KEY,
  markRecoverySuccess,
  routeRecoveryContext,
} from "../lib/error-recovery";
import "../admin-resource.css";

const IDLE_PREFETCH_PAGES = [
  "/app/products",
  "/app/models",
  "/app/health",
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
    if (navigation.state !== "idle") return;
    try {
      const context = routeRecoveryContext(location.pathname);
      const safePath = `${location.pathname}${location.search}`;
      sessionStorage.setItem(
        LAST_SAFE_ROUTE_KEY,
        JSON.stringify({
          path: safePath,
          label: context.area,
          at: Date.now(),
        }),
      );
      markRecoverySuccess(safePath);
    } catch {
      // Safe-route memory is best-effort and never blocks navigation.
    }
  }, [location.pathname, location.search, navigation.state]);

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
          current.includes(href) ? current : [...current, href].slice(-4),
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
    const stagedTimers: number[] = [];
    const warm = () => {
      const connection = (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection;
      if (connection?.saveData || connection?.effectiveType?.includes("2g")) {
        return;
      }
      IDLE_PREFETCH_PAGES.forEach((page, index) => {
        const timer = window.setTimeout(() => {
          prefetchedPagesRef.current.add(page);
          setPrefetchPages((current) =>
            current.includes(page) ? current : [...current, page].slice(-4),
          );
        }, index * 700);
        stagedTimers.push(timer);
      });
    };
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    if (idleWindow.requestIdleCallback) {
      idleId = idleWindow.requestIdleCallback(warm, { timeout: 1800 });
    } else {
      fallbackTimer = window.setTimeout(warm, 900);
    }
    return () => {
      if (idleId !== null) idleWindow.cancelIdleCallback?.(idleId);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      stagedTimers.forEach((timer) => window.clearTimeout(timer));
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
          <span className="c3d-route-pending-spinner" aria-hidden="true" />
          <span>Loading workspace</span>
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
  return <AppRecoveryBoundary />;
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);

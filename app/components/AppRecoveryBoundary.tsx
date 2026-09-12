import { useEffect, useMemo, useState } from "react";
import { isRouteErrorResponse, useLocation, useRouteError } from "react-router";
import {
  classifyRecoveryError,
  createRecoveryReference,
  LAST_SAFE_ROUTE_KEY,
  readableErrorMessage,
  recordRecoveryEvent,
  routeRecoveryContext,
  type SafeRoute,
} from "../lib/error-recovery";

type AutoRetryState = "not-needed" | "scheduled" | "attempted";

function readHttpStatus(error: unknown): number | undefined {
  return isRouteErrorResponse(error) ? error.status : undefined;
}

function savedWorkMessage(status?: number): string {
  if (status === 400 || status === 409 || status === 422) {
    return "Previously saved data remains available. Review the current product state before repeating the failed action.";
  }
  return "Previously saved Configure3D data remains available. If this happened immediately after Save or Publish, verify the current status before repeating the action.";
}

export function AppRecoveryBoundary() {
  const error = useRouteError();
  const location = useLocation();
  const status = readHttpStatus(error);
  const descriptor = useMemo(() => classifyRecoveryError(status), [status]);
  const context = useMemo(
    () => routeRecoveryContext(location.pathname),
    [location.pathname],
  );
  const message = useMemo(() => readableErrorMessage(error), [error]);
  const [referenceId, setReferenceId] = useState("c3d_pending");
  const [occurredAt, setOccurredAt] = useState("");
  const [buildRef, setBuildRef] = useState("current");
  const [lastSafe, setLastSafe] = useState<SafeRoute | null>(null);
  const [autoRetryState, setAutoRetryState] = useState<AutoRetryState>(
    descriptor.autoRetry ? "scheduled" : "not-needed",
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const nextReference = createRecoveryReference();
    const now = new Date();
    setReferenceId(nextReference);
    setOccurredAt(now.toISOString());
    setBuildRef(document.documentElement.dataset.c3dBuild || "current");

    try {
      const parsed = JSON.parse(
        sessionStorage.getItem(LAST_SAFE_ROUTE_KEY) ?? "null",
      ) as SafeRoute | null;
      if (
        parsed?.path?.startsWith("/app") &&
        parsed.path !== `${location.pathname}${location.search}`
      ) {
        setLastSafe(parsed);
      }
    } catch {
      // A missing or malformed safe-route hint must never block recovery.
    }

    recordRecoveryEvent({
      referenceId: nextReference,
      code: descriptor.code,
      path: location.pathname,
      status,
      action: "shown",
      at: now.getTime(),
    });

    if (!descriptor.autoRetry) {
      setAutoRetryState("not-needed");
      return;
    }

    const retryKey = `configure3d:auto-retry:${location.pathname}:${status ?? "unknown"}`;
    let previousAttempt = 0;
    try {
      previousAttempt = Number(sessionStorage.getItem(retryKey) ?? 0);
    } catch {
      // Session storage is optional; recovery must still work when it is blocked.
    }
    if (previousAttempt && now.getTime() - previousAttempt < 60_000) {
      setAutoRetryState("attempted");
      return;
    }

    try {
      sessionStorage.setItem(retryKey, String(now.getTime()));
    } catch {
      // Auto-retry can proceed without persisting a retry hint.
    }
    setAutoRetryState("scheduled");
    recordRecoveryEvent({
      referenceId: nextReference,
      code: descriptor.code,
      path: location.pathname,
      status,
      action: "auto_retry",
      at: now.getTime(),
    });
    const timer = window.setTimeout(() => window.location.reload(), 1800);
    return () => window.clearTimeout(timer);
  }, [
    descriptor.autoRetry,
    descriptor.code,
    location.pathname,
    location.search,
    status,
  ]);

  const diagnostics = useMemo(() => {
    const browser =
      typeof navigator === "undefined"
        ? "Browser unavailable"
        : navigator.userAgent;
    return [
      "Configure3D recovery diagnostics",
      `Reference: ${referenceId}`,
      `Error code: ${descriptor.code}`,
      `Area: ${context.area}`,
      `Route: ${location.pathname}`,
      `HTTP status: ${status ?? "not provided"}`,
      `Build: ${buildRef}`,
      `Occurred: ${occurredAt || "current session"}`,
      `Last safe page: ${lastSafe?.path ?? "not recorded"}`,
      `Automatic retry: ${autoRetryState}`,
      `Message: ${message}`,
      `Browser: ${browser}`,
    ].join("\n");
  }, [
    autoRetryState,
    buildRef,
    context.area,
    descriptor.code,
    lastSafe?.path,
    location.pathname,
    message,
    occurredAt,
    referenceId,
    status,
  ]);

  const logAction = (
    action: "retry" | "safe_route" | "copy",
    at = Date.now(),
  ) => {
    recordRecoveryEvent({
      referenceId,
      code: descriptor.code,
      path: location.pathname,
      status,
      action,
      at,
    });
  };

  const copyDiagnostics = async () => {
    let success = false;
    try {
      await navigator.clipboard.writeText(diagnostics);
      success = true;
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = diagnostics;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      success = document.execCommand("copy");
      textarea.remove();
    }
    setCopied(success);
    if (success) {
      logAction("copy");
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const retry = () => {
    logAction("retry");
    window.location.reload();
  };

  const goBack = () => {
    logAction("safe_route");
    window.history.back();
  };

  const safeWork = savedWorkMessage(status);
  const autoRetryCopy =
    autoRetryState === "scheduled"
      ? "Retrying this view once automatically…"
      : autoRetryState === "attempted"
        ? "Automatic retry was already attempted."
        : descriptor.retryable
          ? "Manual retry is available."
          : "Use a safe route instead of repeating this request.";

  return (
    <main className="c3d-root-error" role="main">
      <section
        className={`c3d-recovery-shell is-${descriptor.category}`}
        role="alert"
        aria-labelledby="c3d-recovery-title"
      >
        <header className="c3d-recovery-hero">
          <div className="c3d-root-error-mark" aria-hidden="true">
            !
          </div>
          <div className="c3d-recovery-hero-copy">
            <div className="c3d-recovery-kicker">{descriptor.label}</div>
            <h1 id="c3d-recovery-title">{descriptor.title}</h1>
            <p>{descriptor.summary}</p>
          </div>
          <div className="c3d-recovery-badges" aria-label="Error status">
            <span className="c3d-recovery-pill">{context.area}</span>
            {status ? (
              <span className="c3d-recovery-pill">HTTP {status}</span>
            ) : null}
            <span className="c3d-recovery-pill is-safe">
              Saved data protected
            </span>
          </div>
        </header>

        <div className="c3d-recovery-grid">
          <div className="c3d-recovery-main">
            <section className="c3d-recovery-panel">
              <div className="c3d-recovery-panel-title">
                <span
                  className="c3d-recovery-icon is-success"
                  aria-hidden="true"
                >
                  ✓
                </span>
                <div>
                  <h2>Your saved work</h2>
                  <p>{safeWork}</p>
                </div>
              </div>
            </section>

            <section className="c3d-recovery-panel">
              <div className="c3d-recovery-panel-title">
                <span className="c3d-recovery-icon" aria-hidden="true">
                  →
                </span>
                <div>
                  <h2>Best next step</h2>
                  <p>{descriptor.nextStep}</p>
                </div>
              </div>
              <div className="c3d-recovery-status-line">
                <span
                  className={`c3d-recovery-status-dot ${autoRetryState === "scheduled" ? "is-live" : ""}`}
                  aria-hidden="true"
                />
                {autoRetryCopy}
              </div>
            </section>

            <div className="c3d-root-error-actions">
              {descriptor.retryable ? (
                <button type="button" className="is-primary" onClick={retry}>
                  Retry this view
                </button>
              ) : null}
              {lastSafe ? (
                <a
                  href={lastSafe.path}
                  onClick={() => logAction("safe_route")}
                  className={descriptor.retryable ? "" : "is-primary"}
                >
                  Return to last safe page
                </a>
              ) : (
                <button
                  type="button"
                  onClick={goBack}
                  className={descriptor.retryable ? "" : "is-primary"}
                >
                  Go back
                </button>
              )}
              <a
                href={context.fallbackPath}
                onClick={() => logAction("safe_route")}
              >
                {context.fallbackLabel}
              </a>
              {context.fallbackPath !== "/app/health" ? (
                <a href="/app/health" onClick={() => logAction("safe_route")}>
                  Open Health
                </a>
              ) : null}
              <a
                href={`/support?ref=${encodeURIComponent(referenceId)}`}
                target="_blank"
                rel="noreferrer"
              >
                Report issue
              </a>
            </div>
          </div>

          <aside className="c3d-recovery-aside" aria-label="Recovery details">
            <div className="c3d-recovery-summary-head">
              <div>
                <span>Recovery reference</span>
                <strong>{referenceId}</strong>
              </div>
              <button type="button" onClick={copyDiagnostics}>
                {copied ? "Copied" : "Copy diagnostics"}
              </button>
            </div>
            <dl className="c3d-recovery-summary-grid">
              <div>
                <dt>Area</dt>
                <dd>{context.area}</dd>
              </div>
              <div>
                <dt>Error code</dt>
                <dd>{descriptor.code}</dd>
              </div>
              <div>
                <dt>Build</dt>
                <dd>{buildRef}</dd>
              </div>
              <div>
                <dt>Occurred</dt>
                <dd>
                  {occurredAt
                    ? new Date(occurredAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })
                    : "Current session"}
                </dd>
              </div>
            </dl>
            <div className="c3d-recovery-message">
              <span>Technical message</span>
              <code>{message}</code>
            </div>
          </aside>
        </div>

        <details className="c3d-recovery-technical">
          <summary>Technical details</summary>
          <div className="c3d-recovery-technical-body">
            <dl>
              <div>
                <dt>Route</dt>
                <dd>
                  <code>{location.pathname}</code>
                </dd>
              </div>
              <div>
                <dt>HTTP status</dt>
                <dd>{status ?? "Not provided"}</dd>
              </div>
              <div>
                <dt>Last safe page</dt>
                <dd>{lastSafe?.path ?? "Not recorded in this tab"}</dd>
              </div>
              <div>
                <dt>Automatic retry</dt>
                <dd>{autoRetryState}</dd>
              </div>
            </dl>
            <p>
              If you contact support, include the recovery reference and copied
              diagnostics. Sensitive token-like values are redacted before they
              are shown here.
            </p>
          </div>
        </details>
      </section>
    </main>
  );
}

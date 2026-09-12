import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

function label(action: string) {
  return action.replaceAll("_", " ").replaceAll(".", " · ");
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "activity",
    () =>
      prisma.auditLog.findMany({
        where: { shop: session.shop },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    8_000,
  );
  const logs = cached.value;
  return {
    logs: logs.map((log) => ({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      actor: log.actor,
      createdAt: log.createdAt.toISOString(),
    })),
  };
};

export default function Activity() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Activity" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Audit trail</div>
            <h2>Workspace activity</h2>
            <p>
              Real persisted mutations across product graphs, publishing, and
              shared resources.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill">Latest {data.logs.length}</span>
          </div>
        </header>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Timeline</div>
              <h3>Recent changes</h3>
              <p>
                Useful for tracing edits and future undo/approval workflows.
              </p>
            </div>
          </div>
          {data.logs.length ? (
            <div className="c3d-activity-list">
              {data.logs.map((log) => (
                <div className="c3d-activity-row" key={log.id}>
                  <span
                    className={`c3d-activity-dot${log.action.includes("published") ? " is-publish" : log.action.includes("updated") || log.action.includes("saved") ? " is-update" : ""}`}
                  />
                  <span className="c3d-activity-copy">
                    <strong>{label(log.action)}</strong>
                    <small>
                      {log.entityType} · {log.entityId}
                      {log.actor ? ` · ${log.actor}` : ""}
                    </small>
                  </span>
                  <span className="c3d-activity-time">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No activity yet</strong>
              <span>
                Product graph changes and resource mutations will appear here.
              </span>
            </div>
          )}
        </section>
      </div>
    </s-page>
  );
}

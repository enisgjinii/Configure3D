import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { sharedProductionSnapshot } from "../saas/library.server";
import { ensureTeamMember, requireTeamPermission } from "../saas/team.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "production");
  const actor = await ensureTeamMember(session);
  const id = params.id;
  if (!id) throw new Response("Missing library item", { status: 400 });
  const item = await sharedProductionSnapshot({
    shop: session.shop,
    itemId: id,
    actor,
  });
  const filename =
    item.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "configure3d-production-definition";
  return new Response(JSON.stringify(item.snapshot, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
};

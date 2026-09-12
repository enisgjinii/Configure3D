import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  ensureTeamMember,
  requireTeamPermission,
  syncDetectedShopifyStaff,
  teamMemberDisplayName,
} from "../saas/team.server";
import {
  roleHasPermission,
  TEAM_PERMISSIONS,
  TEAM_ROLE_COPY,
  TEAM_ROLES,
  type TeamRole,
} from "../saas/team";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const current = await ensureTeamMember(session);
  await syncDetectedShopifyStaff(session.shop);
  const members = await prisma.teamMember.findMany({
    where: { shop: session.shop },
    orderBy: [{ accountOwner: "desc" }, { createdAt: "asc" }],
  });
  return {
    currentRole: current.role,
    canManage: roleHasPermission(current.role, "team:manage"),
    roles: TEAM_ROLES.map((role) => ({
      role,
      ...TEAM_ROLE_COPY[role],
      permissions: TEAM_PERMISSIONS.filter((permission) =>
        roleHasPermission(role, permission),
      ),
    })),
    members: members.map((member) => ({
      id: member.id,
      name: teamMemberDisplayName(member),
      email: member.email,
      role: member.role as TeamRole,
      accountOwner: member.accountOwner,
      collaborator: member.collaborator,
      lastSeenAt: member.lastSeenAt.toISOString(),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const actor = await requireTeamPermission(session, "team:manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent !== "change-role") {
    return Response.json(
      { ok: false, error: "Unsupported team action." },
      { status: 400 },
    );
  }
  const memberId = String(form.get("memberId") ?? "");
  const role = String(form.get("role") ?? "") as TeamRole;
  if (!TEAM_ROLES.includes(role)) {
    return Response.json(
      { ok: false, error: "Choose a valid role." },
      { status: 400 },
    );
  }
  const member = await prisma.teamMember.findFirst({
    where: { id: memberId, shop: session.shop },
  });
  if (!member) {
    return Response.json(
      { ok: false, error: "Team member not found." },
      { status: 404 },
    );
  }
  if (member.accountOwner && role !== "OWNER") {
    return Response.json(
      { ok: false, error: "The Shopify account owner must remain an Owner." },
      { status: 409 },
    );
  }
  if (member.role === role) {
    return Response.json({ ok: true, message: "Role is already up to date." });
  }
  await prisma.$transaction([
    prisma.teamMember.update({
      where: { id: member.id },
      data: { role },
    }),
    prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: actor.email ?? actor.shopifyUserId,
        action: "team.role_changed",
        entityType: "TeamMember",
        entityId: member.id,
        before: { role: member.role },
        after: {
          role,
          memberEmail: member.email,
          shopifyUserId: member.shopifyUserId,
        },
      },
    }),
  ]);
  return Response.json({
    ok: true,
    message: `${teamMemberDisplayName(member)} is now ${TEAM_ROLE_COPY[role].label}.`,
  });
};

export default function TeamPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as
    { ok: boolean; message?: string; error?: string } | undefined;
  return (
    <s-page heading="Team & permissions" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Shopify staff roles</div>
            <h2>Give each person only the controls they need</h2>
            <p>
              Configure3D uses the Shopify staff identity that already opened
              the app. No second password system. The Shopify account owner is
              always an Owner and cannot be demoted.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-success">
              Your role · {TEAM_ROLE_COPY[data.currentRole].label}
            </span>
            <span className="c3d-resource-pill">
              {data.members.length} detected
            </span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}

        {!data.canManage && (
          <s-banner tone="info">
            <s-paragraph>
              Your role is read-only on this page. A Configure3D Owner can
              change staff roles.
            </s-paragraph>
          </s-banner>
        )}

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">People</div>
              <h3>Detected Shopify staff</h3>
              <p>
                Staff appear after Shopify has created an online app session for
                them. New non-owner staff start as Viewer.
              </p>
            </div>
          </div>
          <div className="c3d-team-list">
            {data.members.map((member) => (
              <div className="c3d-team-row" key={member.id}>
                <span className="c3d-team-person">
                  <strong>{member.name}</strong>
                  <small>
                    {member.email ?? "Email unavailable"}
                    {member.accountOwner
                      ? " · Shopify account owner"
                      : member.collaborator
                        ? " · Collaborator"
                        : " · Staff"}
                  </small>
                </span>
                <span className="c3d-resource-pill">
                  {TEAM_ROLE_COPY[member.role].label}
                </span>
                <small>
                  Seen {new Date(member.lastSeenAt).toLocaleDateString()}
                </small>
                {data.canManage && !member.accountOwner ? (
                  <Form method="post" className="c3d-team-role-form">
                    <input type="hidden" name="intent" value="change-role" />
                    <input type="hidden" name="memberId" value={member.id} />
                    <select name="role" defaultValue={member.role}>
                      {data.roles.map((role) => (
                        <option value={role.role} key={role.role}>
                          {role.label}
                        </option>
                      ))}
                    </select>
                    <s-button type="submit" variant="tertiary">
                      Save role
                    </s-button>
                  </Form>
                ) : (
                  <span className="c3d-team-lock">
                    {member.accountOwner ? "Locked Owner" : "Managed by Owner"}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Plain-language access</div>
              <h3>What each role can do</h3>
            </div>
          </div>
          <div className="c3d-team-role-grid">
            {data.roles.map((role) => (
              <article key={role.role}>
                <header>
                  <strong>{role.label}</strong>
                  <span>{role.permissions.length} permissions</span>
                </header>
                <p>{role.description}</p>
                <div>
                  {role.permissions.map((permission) => (
                    <small key={permission}>
                      {permission.replaceAll(":", " · ")}
                    </small>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </s-page>
  );
}

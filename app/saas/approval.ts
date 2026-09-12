export const APPROVAL_KINDS = ["PRICING", "PUBLISH"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export const APPROVAL_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "STALE",
  "CANCELLED",
  "CONSUMED",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_KIND_COPY: Record<
  ApprovalKind,
  { label: string; requestLabel: string; description: string }
> = {
  PRICING: {
    label: "Pricing review",
    requestLabel: "Request pricing review",
    description:
      "Ask a Pricing reviewer or Owner to confirm the current pricing and rule logic.",
  },
  PUBLISH: {
    label: "Publish review",
    requestLabel: "Request publish review",
    description:
      "Ask an Owner to approve this exact draft before it goes live.",
  },
};

export function approvalStatusLabel(status: ApprovalStatus) {
  switch (status) {
    case "PENDING":
      return "Waiting for review";
    case "APPROVED":
      return "Approved";
    case "REJECTED":
      return "Changes requested";
    case "STALE":
      return "Needs a new review";
    case "CANCELLED":
      return "Cancelled";
    case "CONSUMED":
      return "Published";
  }
}

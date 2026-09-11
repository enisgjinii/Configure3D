export function NextStepCard({
  eyebrow = "Recommended next step",
  title,
  description,
  href,
  action,
  secondaryHref,
  secondaryAction,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  href: string;
  action: string;
  secondaryHref?: string;
  secondaryAction?: string;
}) {
  return (
    <aside className="c3d-next-step">
      <div className="c3d-next-step-icon">↗</div>
      <div className="c3d-next-step-copy">
        <span>{eyebrow}</span>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <div className="c3d-next-step-actions">
        <s-button href={href} variant="primary">
          {action}
        </s-button>
        {secondaryHref && secondaryAction && (
          <s-button href={secondaryHref} variant="tertiary">
            {secondaryAction}
          </s-button>
        )}
      </div>
    </aside>
  );
}

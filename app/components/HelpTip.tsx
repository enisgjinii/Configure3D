import { useId } from "react";

export function HelpTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const reactId = useId();
  const id = `c3d-help-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <span className="c3d-help-tip">
      <s-button
        icon="question-circle"
        variant="tertiary"
        interestFor={id}
        accessibilityLabel={`Help: ${label}`}
      />
      <s-tooltip id={id}>{children}</s-tooltip>
    </span>
  );
}

export function HelpLabel({
  children,
  help,
}: {
  children: React.ReactNode;
  help: string;
}) {
  return (
    <span className="c3d-help-label">
      <span>{children}</span>
      <HelpTip label={String(children)}>{help}</HelpTip>
    </span>
  );
}

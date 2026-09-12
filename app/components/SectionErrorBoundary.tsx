import { Component, type ErrorInfo, type ReactNode } from "react";
import { sanitizeDiagnosticMessage } from "../lib/error-recovery";

type Props = {
  children: ReactNode;
  resetKey?: string;
  title?: string;
};

type State = {
  error: Error | null;
};

export class SectionErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Configure3D section render failed", error, info);
  }

  componentDidUpdate(previous: Props) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const message = sanitizeDiagnosticMessage(this.state.error.message);
    return (
      <div className="c3d-local-error" role="alert">
        <div className="c3d-local-error-icon" aria-hidden="true">
          !
        </div>
        <div className="c3d-local-error-copy">
          <div className="c3d-local-error-titleline">
            <strong>{this.props.title ?? "This section could not load"}</strong>
            <span className="c3d-resource-pill">Section only</span>
          </div>
          <span>
            The rest of Configure3D is still available. Retry this section or
            keep working elsewhere.
          </span>
          <details className="c3d-local-error-details">
            <summary>Technical details</summary>
            <code>{message || "Unexpected section render error"}</code>
          </details>
        </div>
        <div className="c3d-local-error-actions">
          <button type="button" onClick={() => this.setState({ error: null })}>
            Retry section
          </button>
          <a href="/app/health">Open Health</a>
        </div>
      </div>
    );
  }
}

export function StageSkeleton() {
  return (
    <div className="c3d-stage-skeleton" aria-label="Loading 3D workspace">
      <div className="c3d-skeleton-canvas" />
      <div className="c3d-skeleton-toolbar">
        <span />
        <span />
        <span />
      </div>
      <div className="c3d-skeleton-caption" />
    </div>
  );
}

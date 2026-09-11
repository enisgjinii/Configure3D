import { Component, type ErrorInfo, type ReactNode } from "react";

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
    return (
      <div className="c3d-local-error" role="alert">
        <div className="c3d-local-error-icon">!</div>
        <div className="c3d-local-error-copy">
          <strong>{this.props.title ?? "This section hit an error"}</strong>
          <span>
            The rest of Configure3D is still available. Retry this section or
            navigate elsewhere.
          </span>
          <small>{this.state.error.message}</small>
        </div>
        <button type="button" onClick={() => this.setState({ error: null })}>
          Retry
        </button>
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

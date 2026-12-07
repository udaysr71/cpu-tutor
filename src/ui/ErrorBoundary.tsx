/** Catches a screen that fails to draw: logs the error and offers a way back to the map. */
import { Component, type ReactNode } from 'react';
import { logError } from './errorLog.ts';

export class ErrorBoundary extends Component<
  { children: ReactNode; onBack: () => void },
  { failed: string | null }
> {
  override state = { failed: null as string | null };

  static getDerivedStateFromError(e: unknown) {
    return { failed: e instanceof Error ? e.message : String(e) };
  }

  override componentDidCatch(e: unknown) {
    logError(e);
  }

  override render() {
    if (this.state.failed === null) return this.props.children;
    return (
      <main className="map">
        <p className="warn-box" role="alert">
          This screen stopped with an error: {this.state.failed}. Your progress is safe. The error
          is in the error log (Settings), and "Report a problem" sends it.
        </p>
        <button
          className="primary"
          onClick={() => {
            this.setState({ failed: null });
            this.props.onBack();
          }}
        >
          Back to the map
        </button>
      </main>
    );
  }
}

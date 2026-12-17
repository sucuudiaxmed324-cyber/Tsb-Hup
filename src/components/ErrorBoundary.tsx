import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Khalad ayaa dhacay.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-8 max-w-md rounded-2xl border border-[#E53935]/40 bg-[var(--tsp-card)] p-6 text-center">
          <h2 className="text-lg font-bold text-[#E53935]">Khalad farsamo ayaa dhacay</h2>
          <p className="mt-2 break-words text-sm text-[var(--tsp-text-muted)]">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="tsp-btn-primary mt-4 px-5 text-sm"
          >
            Dib u isku day
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

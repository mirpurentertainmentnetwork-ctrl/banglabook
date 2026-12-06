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
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Banglabook ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F0F2F5] dark:bg-[#18191A] p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-6 shadow-sm">
            <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] mb-2">
              Something went wrong
            </h1>
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mb-4 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="px-4 py-2 bg-[#0866FF] hover:bg-[#0756D6] text-white font-semibold text-sm rounded-lg transition-colors"
            >
              Reload Banglabook
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

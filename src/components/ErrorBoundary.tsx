import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      friendlyMessage: 'An unexpected error interrupted this screen.',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendlyMessage = 'An unexpected error interrupted this view. Please reload to continue.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('permission')) {
          friendlyMessage =
            'Your current account does not have permission for that database action. Sign in with an authorized account or return to the catalog.';
        } else if (parsed.error.toLowerCase().includes('quota')) {
          friendlyMessage =
            'Daily free-tier database quota was reached. Quota automatically resets the next day.';
        }
      }
    } catch {
      // Keep safe generic message without exposing internals
    }
    return { hasError: true, friendlyMessage };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('GerkiFarms ErrorBoundary:', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E5DED2] rounded-xl p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-[#FBF1EC] text-[#C85A32] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421] mb-2">
              Something went wrong
            </h1>
            <p className="text-sm text-[#5C655E] leading-relaxed mb-6">
              {this.state.friendlyMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143326] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload GerkiFarms
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

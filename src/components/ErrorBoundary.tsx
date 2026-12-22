import { Component, type ErrorInfo, type ReactNode } from 'react';
import { COMPANY } from '@/lib/company';

/**
 * Without this, any rendering error leaves a blank white page. It also covers a
 * page chunk that no longer exists because a new version was deployed while the
 * tab was open, which a reload fixes.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('The page crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="card p-8 max-w-md text-center">
          <h1 className="text-lg font-bold text-slate-900 mb-1">Something went wrong</h1>
          <p className="text-sm text-slate-500 mb-5">
            Your leads are safe. Reload the page to carry on. If it happens again, email{' '}
            {COMPANY.supportEmail}.
          </p>
          <button onClick={() => window.location.reload()} className="btn-primary">
            Reload
          </button>
        </div>
      </div>
    );
  }
}

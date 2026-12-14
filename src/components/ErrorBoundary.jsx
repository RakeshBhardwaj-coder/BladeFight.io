import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error || 'Unexpected error'),
    };
  }

  componentDidCatch(error, info) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
          <div className="cartoon-panel max-w-md w-full rounded-3xl p-6 text-center space-y-4">
            <h1 className="font-display text-2xl font-bold text-[#FFD426]">Something went wrong</h1>
            <p className="text-xs text-slate-300 font-bold break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cartoon-btn-sm px-5 py-2.5 rounded-2xl bg-gradient-to-b from-[#FF8E2B] to-[#EA580C] text-[#FFFDF7] text-xs font-display font-bold cursor-pointer"
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

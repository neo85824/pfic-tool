import { Component, type ErrorInfo, type ReactNode } from 'react'

/** A page that cannot be drawn says so, instead of going white. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div role="alert" className="bg-white rounded-xl border border-slate-200 p-10 max-w-lg mx-auto text-center">
          <p className="text-slate-700 mb-4">Something went wrong on this page.</p>
          <div className="flex justify-center gap-3">
            <button onClick={() => window.location.reload()} className="bg-blue-600 text-white px-5 py-2 rounded-lg text-sm hover:bg-blue-700">
              Reload
            </button>
            {/* A plain link: a full page load also leaves the failed state. */}
            <a href="/" className="text-sm px-5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50">
              Back to clients
            </a>
          </div>
        </div>
      </div>
    )
  }
}

import { Component } from "react";

/**
 * Last line of defence for the renderer (A0-T4).
 *
 * A render error must never leave the owner with a blank white window: this
 * boundary shows that their data is safe, where the log file lives (so support
 * can identify the crash location), and a Reload button. The error is also sent to the
 * main process, which rate-limits it and records only sanitized crash diagnostics. The renderer itself never writes files or touches the database.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, logDir: "" };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidMount() {
    this.loadLogDir();
  }

  componentDidCatch(error, info) {
    const payload = {
      message: String(error?.message || error || "Unknown renderer error"),
      stack: String(error?.stack || info?.componentStack || ""),
    };
    try {
      window.electron?.ipcRenderer?.send("renderer-error", payload);
    } catch {
      // Reporting must never throw while the UI is already broken.
    }
  }

  async loadLogDir() {
    try {
      const result = await window.electron?.ipcRenderer?.invoke("get-log-path");
      if (result?.success && result.data?.dir) {
        this.setState({ logDir: result.data.dir });
      }
    } catch {
      // Not fatal: the fallback text still tells the owner where logs live.
    }
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-8 shadow-xl">
          <h1 className="text-xl font-semibold">Something went wrong — your data is safe</h1>
          <p className="mt-3 text-sm text-slate-300">
            The screen hit an unexpected error. Your members, payments and attendance are stored
            locally and were not changed.
          </p>
          <p className="mt-4 text-sm text-slate-400">
            Log file folder:{" "}
            <span className="break-all font-mono text-slate-200">
              {this.state.logDir || "userData/logs"}
            </span>
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

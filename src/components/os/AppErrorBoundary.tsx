// REDSEC OS — AppErrorBoundary: a tiny crash shield for app surfaces.
// If an app's render tree throws (a bad link row, a broken iframe payload, a
// corrupted cached list…), the OS keeps running — the app shows a recoverable
// panel instead of a white screen. One click reloads the app clean.
'use client'

import React from 'react'
import { AlertTriangle } from 'lucide-react'

interface Props {
  appName: string
  children: React.ReactNode
}

interface State {
  error: Error | null
}

export default class AppErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error): void {
    // logged, never fatal — the OS shell stays alive
    try {
      console.error(`[redsec] ${this.props.appName} recovered from a crash:`, error?.message)
    } catch {
      /* console blocked */
    }
  }

  private reset = () => this.setState({ error: null })

  render(): React.ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-[#10141f] p-8 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15">
          <AlertTriangle className="h-7 w-7 text-amber-300" />
        </div>
        <div>
          <div className="text-sm font-semibold text-slate-100">{this.props.appName} hit a snag — nothing was lost</div>
          <div className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-400">
            The app recovered safely. Everything you saved lives on the server and is still there. Reload to continue.
          </div>
        </div>
        <button
          type="button"
          onClick={this.reset}
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500"
        >
          Reload {this.props.appName}
        </button>
      </div>
    )
  }
}

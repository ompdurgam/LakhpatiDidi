import { Component, type ErrorInfo, type ReactNode } from "react"

import { EmptyState } from "./EmptyState"

type Props = { children: ReactNode; fallbackMessage: string; retryLabel: string }
type State = { hasError: boolean }

/** Isolates runtime render errors inside a workspace panel without breaking the navigation shell. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Workspace error:", error, info)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <EmptyState>
        <p>{this.props.fallbackMessage}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => this.setState({ hasError: false })}
        >
          {this.props.retryLabel}
        </button>
      </EmptyState>
    )
  }
}

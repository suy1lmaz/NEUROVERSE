import { Component, ReactNode } from 'react';

/** Keeps a failure inside one lab from taking down the whole application. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (this.state.error)
      return (
        <div className="loading">
          <p className="err">This module hit an error: {this.state.error.message}</p>
          <button className="btn" onClick={() => this.setState({ error: null })}>
            Reload module
          </button>
        </div>
      );
    return this.props.children;
  }
}

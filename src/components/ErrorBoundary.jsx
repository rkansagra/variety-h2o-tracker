import { Component } from "react";
import { reportError } from "../lib/errorReporting";

// Catches a crash anywhere below it, shows `fallback` (the crash screen) instead of a blank page,
// and reports the error. A small boundary of our own rather than Sentry's, so Sentry itself can
// load after the page does (lib/errorReporting.js).
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    reportError(error, { contexts: { react: { componentStack: info?.componentStack } } });
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

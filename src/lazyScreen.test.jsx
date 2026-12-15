import { Component, Suspense } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { lazyScreen } from "./lib/lazyScreen.js";

// Stands in for the app's crash screen: shows what a lazy screen threw.
class CrashScreen extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    return this.state.error ? <p>crashed: {this.state.error.message}</p> : this.props.children;
  }
}

function renderLazy(Screen) {
  return render(
    <CrashScreen>
      <Suspense fallback={<p>Loading…</p>}>
        <Screen />
      </Suspense>
    </CrashScreen>,
  );
}

// Lets a settled import reach React and React re-render (inside act, or React holds the update).
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe("lazyScreen", () => {
  afterEach(() => vi.restoreAllMocks());

  it("renders a module's default export", async () => {
    const Screen = lazyScreen(async () => ({ default: () => <p>History</p> }));
    renderLazy(Screen);
    expect(await screen.findByText("History")).toBeInTheDocument();
  });

  it("renders a named export", async () => {
    const Screen = lazyScreen(async () => ({ Login: () => <p>Sign in</p> }), "Login");
    renderLazy(Screen);
    expect(await screen.findByText("Sign in")).toBeInTheDocument();
  });

  // VARIETY-H2O-3: after a deploy, main.jsx's vite:preloadError handler reloads the page and
  // calls preventDefault(), so Vite resolves the failed import with undefined.
  it("keeps showing the loading state, not the crash screen, while a reload is underway", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Screen = lazyScreen(async () => undefined);
    renderLazy(Screen);
    await settle();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText(/crashed/)).not.toBeInTheDocument();
    expect(console.error).not.toHaveBeenCalled();
  });

  // The handler skipped the reload (its loop guard, or storage blocked): the failure reaches the
  // crash screen, which offers Reload, instead of a page that waits forever.
  it("lets a failed import reach the crash screen when no reload is coming", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Screen = lazyScreen(async () => {
      throw new TypeError("Failed to fetch dynamically imported module");
    });
    renderLazy(Screen);
    expect(await screen.findByText(/crashed: Failed to fetch/)).toBeInTheDocument();
  });
});

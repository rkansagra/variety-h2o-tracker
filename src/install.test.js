import { describe, it, expect } from "vitest";
import { iosInstallState } from "./lib/install.js";

const iphone = (standalone) => ({ standalone, maxTouchPoints: 5 });
const win = (standaloneDisplay = false) => ({ matchMedia: () => ({ matches: standaloneDisplay }) });

describe("iosInstallState", () => {
  it("offers the install on an iPhone or iPad browser", () => {
    expect(iosInstallState({ nav: iphone(false), win: win() })).toBe("installable");
  });

  it("knows when it's already opened from the Home Screen", () => {
    expect(iosInstallState({ nav: iphone(true), win: win() })).toBe("installed");
    expect(iosInstallState({ nav: iphone(false), win: win(true) })).toBe("installed");
  });

  it("never offers it elsewhere: Android, desktop, a Mac, or the Android app", () => {
    // Android and desktop browsers have no navigator.standalone.
    expect(iosInstallState({ nav: { maxTouchPoints: 5 }, win: win() })).toBe("unsupported");
    // A Mac may define it, but has no touch screen.
    expect(iosInstallState({ nav: { standalone: false, maxTouchPoints: 0 }, win: win() })).toBe("unsupported");
    expect(iosInstallState({ nav: iphone(false), win: win(), isNative: true })).toBe("unsupported");
    expect(iosInstallState({ nav: undefined, win: undefined })).toBe("unsupported");
  });
});

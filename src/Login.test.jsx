import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { createSupabaseMock } from "./test/supabaseMock.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { Login } = await import("./screens/Login.jsx");
const { ForgotPassword } = await import("./screens/ForgotPassword.jsx");
const { UserContext } = await import("./userContext.js");

// This is a pure component test: it supplies its own fake UserContext value instead of the
// real UserProvider, so it exercises Login's own rendering/interaction logic (what it does
// with what sendSignInCode()/verifySignInCode()/login() return) without also depending on
// UserProvider's Supabase bootstrapping. See UserProvider.test.jsx for that integration-level
// coverage, in particular of the contracts this component relies on.
function renderLogin(contextOverrides = {}, initialEntry = "/login") {
  const context = {
    login: vi.fn(async () => true),
    loginWithGoogle: vi.fn(async () => true),
    sendSignInCode: vi.fn(async () => true),
    verifySignInCode: vi.fn(async () => true),
    isPasswordRecovery: false,
    requestPasswordReset: vi.fn(async () => true),
    completePasswordReset: vi.fn(async () => true),
    ...contextOverrides,
  };

  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <UserContext.Provider value={context}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/" element={<div id="test-home" />} />
        </Routes>
      </UserContext.Provider>
    </MemoryRouter>
  );

  return context;
}

async function openStaffSignIn(user) {
  await user.click(document.getElementById("vh2o-login-staff-link"));
}

// Pretends to be Safari on an iPhone (navigator.standalone exists only on iOS), not yet installed.
function pretendIphone() {
  Object.defineProperty(navigator, "standalone", { configurable: true, value: false });
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
}

describe("Login / iPhone: add to Home Screen first", () => {
  afterEach(() => {
    delete navigator.standalone;
    delete navigator.maxTouchPoints;
  });

  it("offers Add to Home Screen instead of the code form, with the steps one tap away", async () => {
    pretendIphone();
    const user = userEvent.setup();
    renderLogin();

    expect(screen.getByRole("heading", { name: "Add Variety H2O to your Home Screen" })).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-code-request-form")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-login-install-steps")).not.toBeInTheDocument();

    await user.click(document.getElementById("vh2o-login-install-show-steps-btn"));
    const steps = document.getElementById("vh2o-login-install-steps");
    expect(steps).toHaveTextContent("Tap the Share button");
    expect(steps).toHaveTextContent("Add to Home Screen");
    expect(steps).toHaveTextContent("sign in there");
    expect(document.getElementById("vh2o-login-install-help")).toHaveTextContent("open varietyh2o.com in Safari");
  });

  it("can be skipped, to sign in in the browser", async () => {
    pretendIphone();
    const user = userEvent.setup();
    const context = renderLogin();

    await user.click(document.getElementById("vh2o-login-install-skip-btn"));
    expect(document.getElementById("vh2o-login-install")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "maria@example.com");
    await user.click(document.getElementById("vh2o-login-send-code-btn"));
    expect(context.sendSignInCode).toHaveBeenCalledWith("maria@example.com");
  });

  it("goes straight to sign-in once opened from the Home Screen", () => {
    pretendIphone();
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    renderLogin();

    expect(document.getElementById("vh2o-login-install")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-login-code-request-form")).toBeInTheDocument();
  });

  it("keeps Staff sign-in one tap away", async () => {
    pretendIphone();
    const user = userEvent.setup();
    renderLogin();

    await openStaffSignIn(user);
    expect(document.getElementById("vh2o-login-staff-form")).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-install")).not.toBeInTheDocument();
  });

  it("isn't offered anywhere but iOS", () => {
    renderLogin();
    expect(document.getElementById("vh2o-login-install")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-login-code-request-form")).toBeInTheDocument();
  });
});

describe("Login / customers: emailed code", () => {
  it("links to the privacy policy (a Google Play requirement) in a new tab", () => {
    renderLogin();

    const link = document.getElementById("vh2o-login-privacy-link");
    expect(link).toHaveAttribute("href", "https://varietyh2o.com/privacy/");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("asks only for an email, with no password field", () => {
    renderLogin();

    expect(screen.getByLabelText("Email")).toHaveAttribute("id", "vh2o-login-email-input");
    expect(document.getElementById("vh2o-login-password-input")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-login-email-input")).not.toHaveAttribute("placeholder");
  });

  it("emails a code, then signs in with it", async () => {
    const user = userEvent.setup();
    const context = renderLogin();

    await user.type(document.getElementById("vh2o-login-email-input"), "Jane@Example.com");
    await user.click(document.getElementById("vh2o-login-send-code-btn"));

    expect(context.sendSignInCode).toHaveBeenCalledWith("Jane@Example.com");
    expect(document.getElementById("vh2o-login-code-sent-to")).toHaveTextContent("jane@example.com");

    await user.type(screen.getByLabelText("Sign-in code"), "12 34-56");
    expect(screen.getByLabelText("Sign-in code")).toHaveValue("123456");
    await user.click(document.getElementById("vh2o-login-verify-code-btn"));

    expect(context.verifySignInCode).toHaveBeenCalledWith("jane@example.com", "123456");
  });

  it("stays on the email step and shows the error when the code can't be sent", async () => {
    const user = userEvent.setup();
    renderLogin({ sendSignInCode: vi.fn(async () => "Email rate limit exceeded") });

    await user.type(document.getElementById("vh2o-login-email-input"), "jane@example.com");
    await user.click(document.getElementById("vh2o-login-send-code-btn"));

    expect(await screen.findByText("Email rate limit exceeded")).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-code-input")).not.toBeInTheDocument();
  });

  it("shows a wrong-code error, can resend, and can go back to change the email", async () => {
    const user = userEvent.setup();
    const context = renderLogin({ verifySignInCode: vi.fn(async () => "Token has expired or is invalid") });

    await user.type(document.getElementById("vh2o-login-email-input"), "jane@example.com");
    await user.click(document.getElementById("vh2o-login-send-code-btn"));
    await user.type(screen.getByLabelText("Sign-in code"), "000000");
    await user.click(document.getElementById("vh2o-login-verify-code-btn"));
    expect(await screen.findByText("Token has expired or is invalid")).toBeInTheDocument();

    await user.click(document.getElementById("vh2o-login-resend-code-btn"));
    expect(context.sendSignInCode).toHaveBeenLastCalledWith("jane@example.com");
    expect(await screen.findByText("We sent a new code.")).toBeInTheDocument();

    await user.click(document.getElementById("vh2o-login-change-email-btn"));
    expect(document.getElementById("vh2o-login-email-input")).toHaveValue("jane@example.com");
  });

  it("kicks off Google sign-in when its button is clicked", async () => {
    const user = userEvent.setup();
    const context = renderLogin();

    await user.click(document.getElementById("vh2o-login-google-btn"));

    expect(context.loginWithGoogle).toHaveBeenCalled();
  });

  it("shows an error instead of a crash if loginWithGoogle() fails to start", async () => {
    const user = userEvent.setup();
    renderLogin({ loginWithGoogle: vi.fn(async () => "Unable to start Google sign-in") });

    await user.click(document.getElementById("vh2o-login-google-btn"));

    expect(await screen.findByText("Unable to start Google sign-in")).toBeInTheDocument();
  });

  it("hides Continue with Google in the native app, where Google blocks embedded-webview OAuth", () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    try {
      renderLogin();
      expect(document.getElementById("vh2o-login-google-btn")).not.toBeInTheDocument();
      expect(document.getElementById("vh2o-login-send-code-btn")).toBeInTheDocument();
    } finally {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    }
  });

  // Google sign-in (and emailed links) come back to /login with a session already in place, so
  // there's no submit handler to navigate -- the page has to notice on its own.
  it("leaves /login for the app once someone is signed in, e.g. back from Google", () => {
    renderLogin({ currentUser: { id: 2, name: "Tester" } });

    expect(document.getElementById("test-home")).toBeInTheDocument();
  });
});

describe("Login / staff: password", () => {
  it("submits the entered email/password to login()", async () => {
    const user = userEvent.setup();
    const context = renderLogin();
    await openStaffSignIn(user);

    await user.type(document.getElementById("vh2o-login-username-input"), "admin@example.com");
    await user.type(document.getElementById("vh2o-login-password-input"), "hunter2");
    await user.click(document.getElementById("vh2o-login-submit"));

    expect(context.login).toHaveBeenCalledWith("admin@example.com", "hunter2");
  });

  it("shows the message login() returns instead of navigating away", async () => {
    const user = userEvent.setup();
    renderLogin({ login: vi.fn(async () => "No VH2O profile is linked to this account yet.") });
    await openStaffSignIn(user);

    await user.type(document.getElementById("vh2o-login-username-input"), "admin@example.com");
    await user.type(document.getElementById("vh2o-login-password-input"), "hunter2");
    await user.click(document.getElementById("vh2o-login-submit"));

    expect(await screen.findByText("No VH2O profile is linked to this account yet.")).toBeInTheDocument();
  });

  it("switches back to customer sign-in", async () => {
    const user = userEvent.setup();
    renderLogin();
    await openStaffSignIn(user);

    await user.click(document.getElementById("vh2o-login-customer-link"));

    expect(document.getElementById("vh2o-login-send-code-btn")).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-password-input")).not.toBeInTheDocument();
  });

  it("hides password-reset fields behind a Forgot password? link", async () => {
    const user = userEvent.setup();
    renderLogin();
    expect(document.getElementById("vh2o-login-forgot-link")).not.toBeInTheDocument();
    await openStaffSignIn(user);

    expect(document.getElementById("vh2o-login-forgot-link")).toHaveAttribute("href", "/forgot-password");
    expect(document.getElementById("vh2o-forgot-email-input")).not.toBeInTheDocument();
  });

  it("carries the typed email over to the forgot-password page and sends the reset from there", async () => {
    const user = userEvent.setup();
    const context = renderLogin();
    await openStaffSignIn(user);

    await user.type(document.getElementById("vh2o-login-username-input"), "admin@example.com");
    await user.click(document.getElementById("vh2o-login-forgot-link"));

    expect(document.getElementById("vh2o-forgot-email-input")).toHaveValue("admin@example.com");
    await user.click(document.getElementById("vh2o-forgot-submit"));

    expect(context.requestPasswordReset).toHaveBeenCalledWith("admin@example.com");
    expect(await screen.findByText(/check your email for a password reset link/i)).toBeInTheDocument();
  });

  it("shows the message requestPasswordReset() returns on the forgot-password page", async () => {
    const user = userEvent.setup();
    renderLogin({ requestPasswordReset: vi.fn(async () => "Enter a valid email") }, "/forgot-password");

    await user.type(document.getElementById("vh2o-forgot-email-input"), "admin@example.com");
    await user.click(document.getElementById("vh2o-forgot-submit"));

    expect(await screen.findByText("Enter a valid email")).toBeInTheDocument();
  });

  it("links back to login from the forgot-password page", async () => {
    const user = userEvent.setup();
    renderLogin({}, "/forgot-password");

    await user.click(document.getElementById("vh2o-forgot-back-link"));

    expect(document.getElementById("vh2o-login-root")).toBeInTheDocument();
  });

  it("opens the staff form with the new-password fields for a password-recovery session", () => {
    renderLogin({ currentUser: { id: 1, name: "Admin" }, isPasswordRecovery: true });

    expect(document.getElementById("vh2o-login-staff-form")).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-recovery-submit")).toBeInTheDocument();
    expect(document.getElementById("vh2o-login-customer-link")).not.toBeInTheDocument();
  });

  it("only renders the new-password recovery fields when isPasswordRecovery is true", async () => {
    const user = userEvent.setup();
    renderLogin({ isPasswordRecovery: false });
    await openStaffSignIn(user);
    expect(document.getElementById("vh2o-login-recovery-submit")).not.toBeInTheDocument();
  });

  it("gives every field an accessible name, not just placeholder text", () => {
    renderLogin({ isPasswordRecovery: true });

    expect(screen.getByLabelText("Email")).toHaveAttribute("id", "vh2o-login-username-input");
    expect(screen.getByLabelText("Password")).toHaveAttribute("id", "vh2o-login-password-input");
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm new password")).toBeInTheDocument();
  });

  it("gives the forgot-password email field an accessible name", () => {
    renderLogin({}, "/forgot-password");
    expect(screen.getByLabelText("Email")).toHaveAttribute("id", "vh2o-forgot-email-input");
  });
});

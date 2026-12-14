import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FROM,
  buildWelcomeEmail,
  escapeHtml,
  sendWithResend,
  skipReason,
  validateRequest,
  welcomeIdempotencyKey,
} from "./welcome.ts";

const customer = {
  id: "8f1c0d3e-0000-4000-8000-000000000043",
  legacy_id: 1043,
  name: "Eli Rivera",
  email: "eli@example.com",
  has_login: false,
  anonymized_at: null,
};

const store = { address_line1: "123 Main St", address_line2: "Tucson, AZ 85701", phone_display: "(520) 555-0100" };

describe("validateRequest", () => {
  it("accepts a positive whole customer number", () => {
    expect(validateRequest({ customerNumber: 1043 })).toEqual({ customerNumber: 1043 });
  });

  it.each([null, {}, { customerNumber: "1043" }, { customerNumber: 0 }, { customerNumber: -4 }, { customerNumber: 1.5 }])(
    "refuses %j",
    (body) => {
      expect(() => validateRequest(body)).toThrow("customerNumber must be a positive whole number");
    },
  );
});

describe("skipReason", () => {
  it("sends to a customer who can't sign in yet", () => {
    expect(skipReason(customer)).toBeNull();
  });

  it("skips a missing, deleted, already-signed-in, or email-less customer", () => {
    expect(skipReason(null)).toBe("not_found");
    expect(skipReason({ ...customer, anonymized_at: "2026-12-01T00:00:00Z", email: null })).toBe("deleted");
    expect(skipReason({ ...customer, has_login: true })).toBe("has_login");
    expect(skipReason({ ...customer, email: null })).toBe("no_email");
  });
});

describe("buildWelcomeEmail", () => {
  it("tells the customer their number and how to sign in with their email", () => {
    const email = buildWelcomeEmail(customer, store);
    expect(email.subject).toBe("Your Variety H2O + Ice Cream account is ready");
    for (const body of [email.text, email.html]) {
      expect(body).toContain("Eli Rivera");
      expect(body).toContain("1043");
      expect(body).toContain("eli@example.com");
      expect(body).toContain("6-digit code");
      expect(body).toContain("(520) 555-0100");
      expect(body).toContain("123 Main St, Tucson, AZ 85701");
    }
    expect(email.text).toContain("https://varietyh2o.com/login");
    expect(email.html).toContain('href="https://varietyh2o.com/login"');
  });

  it("is marked up for screen readers: language, title, one heading", () => {
    const { html, subject } = buildWelcomeEmail(customer, store);
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('<div lang="en" dir="ltr"');
    expect(html).toContain(`<title>${subject}</title>`);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("still reads right without the store's details", () => {
    const email = buildWelcomeEmail(customer, null);
    expect(email.text).toContain("Questions? Ask us at the counter.");
    expect(email.text).not.toContain("undefined");
    expect(email.html).not.toContain("undefined");
  });

  it("escapes a name in the HTML, so it can't add markup", () => {
    const email = buildWelcomeEmail({ ...customer, name: '<a href="https://evil.example">Eli</a>' }, store);
    expect(email.html).not.toContain('<a href="https://evil.example">');
    expect(email.html).toContain("&lt;a href=&quot;https://evil.example&quot;&gt;Eli&lt;/a&gt;");
  });

  it("escapes every HTML special character", () => {
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });
});

describe("welcomeIdempotencyKey", () => {
  it("is the same for a repeat, ignoring the address's case", async () => {
    const key = await welcomeIdempotencyKey(customer);
    expect(key).toMatch(/^welcome-email\/8f1c0d3e-0000-4000-8000-000000000043\/[0-9a-f]{32}$/);
    expect(await welcomeIdempotencyKey({ ...customer, email: "Eli@Example.com" })).toBe(key);
  });

  it("changes with a corrected address, so the right inbox still gets one", async () => {
    const key = await welcomeIdempotencyKey(customer);
    expect(await welcomeIdempotencyKey({ ...customer, email: "eli.rivera@example.com" })).not.toBe(key);
  });

  it("doesn't spell out the address", async () => {
    expect(await welcomeIdempotencyKey(customer)).not.toContain("eli");
  });
});

describe("sendWithResend", () => {
  const email = buildWelcomeEmail(customer, store);

  it("posts the email to Resend with the API key and an idempotency key", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
    await sendWithResend({ fetch: fetchMock, apiKey: "re_test", from: DEFAULT_FROM, to: customer.email, email, idempotencyKey: "welcome-x" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test", "Idempotency-Key": "welcome-x" });
    expect(JSON.parse(init.body)).toEqual({
      from: DEFAULT_FROM,
      to: ["eli@example.com"],
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  });

  it("throws when Resend refuses, naming only the status", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "eli@example.com is invalid" }), { status: 422 }));
    await expect(
      sendWithResend({ fetch: fetchMock, apiKey: "re_test", from: DEFAULT_FROM, to: customer.email, email, idempotencyKey: "welcome-x" }),
    ).rejects.toThrow(/^Resend answered 422$/);
  });
});

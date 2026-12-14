// The welcome email (ROADMAP item W): when staff add a customer, or save an imported customer's
// email, this tells them their account is ready and how to sign in. Pure (fetch is passed in), so Vitest tests it without Deno or the
// network; index.ts does the HTTP and database parts.

export const APP_URL = "https://varietyh2o.com";
export const DEFAULT_FROM = "Variety H2O + Ice Cream <no-reply@varietyh2o.com>";
export const STORE_NAME = "Variety H2O + Ice Cream";
const RESEND_URL = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

// A row from admin_get_customer() (schema.sql).
export interface Customer {
  id: string;
  legacy_id: number;
  name: string;
  email: string | null;
  has_login: boolean;
  anonymized_at: string | null;
}

// The store_info columns the footer uses; any may be missing.
export interface StoreInfo {
  address_line1?: string | null;
  address_line2?: string | null;
  phone_display?: string | null;
}

export interface WelcomeEmail {
  subject: string;
  text: string;
  html: string;
}

export function validateRequest(body: unknown): { customerNumber: number } {
  const customerNumber = (body as { customerNumber?: unknown } | null)?.customerNumber;
  if (typeof customerNumber !== "number" || !Number.isInteger(customerNumber) || customerNumber < 1) {
    throw new Error("customerNumber must be a positive whole number");
  }
  return { customerNumber };
}

// Why this customer gets no welcome email, or null when they should get one. Only customers who
// can't sign in yet need one; a deleted customer's record has no email left to send to.
export type SkipReason = "not_found" | "deleted" | "has_login" | "no_email";

export function skipReason(customer: Customer | null): SkipReason | null {
  if (!customer) return "not_found";
  if (customer.anonymized_at) return "deleted";
  if (customer.has_login) return "has_login";
  if (!customer.email) return "no_email";
  return null;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildWelcomeEmail(customer: Customer, store: StoreInfo | null, appUrl = APP_URL): WelcomeEmail {
  const loginUrl = `${appUrl}/login`;
  const address = [store?.address_line1, store?.address_line2].filter(Boolean).join(", ");
  const phone = store?.phone_display || "";
  const questions = phone
    ? `Questions? Ask us at the counter or call ${phone}.`
    : "Questions? Ask us at the counter.";
  const email = customer.email ?? "";

  const subject = `Your ${STORE_NAME} account is ready`;

  const text = [
    `Hi ${customer.name},`,
    "",
    `Welcome to ${STORE_NAME}! You can now see your prepaid water gallons and recent visits online.`,
    "",
    `Your customer number is ${customer.legacy_id}.`,
    "",
    "To sign in:",
    `1. Go to ${loginUrl}`,
    `2. Enter this email address: ${email}`,
    "3. We'll email you a 6-digit code. Type it in, and you're signed in. No password needed.",
    "",
    questions,
    "",
    STORE_NAME,
    ...(address ? [address] : []),
    "",
    "You're getting this email because our staff added this address to your customer account.",
  ].join("\n");

  const e = escapeHtml;
  // lang/dir on <html> and on body's child, a <title>, and one <h1>: what screen readers in mail
  // apps need. No images, so no alt text to get wrong.
  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  <title>${e(subject)}</title>
</head>
<body style="margin: 0; padding: 0;">
<div lang="en" dir="ltr" style="font-family: Arial, Helvetica, sans-serif; font-size: 16px; line-height: 1.5; color: #1f2937; max-width: 560px; margin: 0 auto; padding: 16px;">
  <h1 style="margin: 0 0 16px; font-size: 22px;">Welcome to ${e(STORE_NAME)}</h1>
  <p>Hi ${e(customer.name)},</p>
  <p>You can now see your prepaid water gallons and recent visits online.</p>
  <p>Your customer number is <strong>${customer.legacy_id}</strong>.</p>
  <p style="margin-bottom: 4px;"><strong>To sign in:</strong></p>
  <ol style="margin-top: 0; padding-left: 20px;">
    <li>Go to <a href="${e(loginUrl)}">${e(loginUrl.replace(/^https:\/\//, ""))}</a></li>
    <li>Enter this email address: <strong>${e(email)}</strong></li>
    <li>We'll email you a 6-digit code. Type it in, and you're signed in. No password needed.</li>
  </ol>
  <p>${e(questions)}</p>
  <p style="color: #6b7280; font-size: 13px; margin-top: 24px;">
    ${e(STORE_NAME)}${address ? `<br />${e(address)}` : ""}<br />
    You're getting this email because our staff added this address to your customer account.
  </p>
</div>
</body>
</html>
`;

  return { subject, text, html };
}

// One welcome per customer and address: a retry or double click within 24 hours sends nothing
// new, but a corrected address gets its own email. The address is hashed, not spelled out.
export async function welcomeIdempotencyKey(customer: Customer): Promise<string> {
  const bytes = new TextEncoder().encode((customer.email ?? "").toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return `welcome-email/${customer.id}/${hex}`;
}

// Sends one email through Resend's HTTP API; throws on any failure. The idempotency key makes a
// repeat of the same send (a retry, a double click) within 24 hours return the first result
// instead of sending a second email.
export async function sendWithResend(options: {
  fetch: typeof fetch;
  apiKey: string;
  from: string;
  to: string;
  email: WelcomeEmail;
  idempotencyKey: string;
}): Promise<void> {
  const response = await options.fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": options.idempotencyKey,
    },
    body: JSON.stringify({
      from: options.from,
      to: [options.to],
      subject: options.email.subject,
      text: options.email.text,
      html: options.email.html,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Resend answered ${response.status}`);
  }
}

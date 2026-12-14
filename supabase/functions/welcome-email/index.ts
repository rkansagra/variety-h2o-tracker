// welcome-email Edge Function: POST { customerNumber } -> { sent: true } (ROADMAP item W).
//
// The app calls it right after staff add a customer or save an imported customer's email. It runs as the caller, never with the
// service-role key: admin_get_customer() refuses anyone who isn't an admin, and the address comes
// from that record, never from the request, so the function can't be used to email anyone else.
// Only customers with no login yet get one. Logs carry the outcome only, never a name or address.
// Secrets: RESEND_API_KEY (required), WELCOME_FROM (optional sender, default in welcome.ts).
import { callerClient, corsHeaders, json } from "../_shared/http.ts";
import {
  DEFAULT_FROM,
  type Customer,
  type SkipReason,
  type StoreInfo,
  buildWelcomeEmail,
  sendWithResend,
  skipReason,
  validateRequest,
  welcomeIdempotencyKey,
} from "./welcome.ts";

const SKIPPED: Record<SkipReason, { status: number; message: string }> = {
  not_found: { status: 404, message: "No customer has that number" },
  deleted: { status: 409, message: "This customer's data was deleted" },
  has_login: { status: 409, message: "This customer can already sign in" },
  no_email: { status: 409, message: "This customer has no email yet" },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const log = (fields: Record<string, unknown>) => console.log(JSON.stringify({ event: "welcome_email", ...fields }));

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in first" }, 401);

  let request;
  try {
    request = validateRequest(await req.json());
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }

  const supabase = callerClient(authorization);
  const { data: customer, error: lookupError } = await supabase
    .rpc("admin_get_customer", { p_legacy_id: request.customerNumber }, { get: true })
    .maybeSingle<Customer>();
  if (lookupError) {
    // P0001 is the function's own "Only admins can look up customers".
    const notAdmin = lookupError.code === "P0001";
    log({ ok: false, error_kind: notAdmin ? "not_admin" : "lookup_failed" });
    return notAdmin
      ? json({ error: "Only admins can send welcome emails" }, 403)
      : json({ error: "Couldn't look up the customer. Try again." }, 502);
  }

  const skip = skipReason(customer);
  if (skip) {
    log({ ok: false, error_kind: skip });
    return json({ error: SKIPPED[skip].message }, SKIPPED[skip].status);
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    log({ ok: false, error_kind: "no_api_key" });
    return json({ error: "Welcome emails aren't set up yet (no API key)" }, 503);
  }

  // The footer's address and phone; the email still goes out without them.
  const { data: store } = await supabase
    .from("store_info")
    .select("address_line1, address_line2, phone_display")
    .maybeSingle<StoreInfo>();

  try {
    await sendWithResend({
      fetch,
      apiKey,
      from: Deno.env.get("WELCOME_FROM") || DEFAULT_FROM,
      to: customer!.email!,
      email: buildWelcomeEmail(customer!, store),
      idempotencyKey: await welcomeIdempotencyKey(customer!),
    });
  } catch (error) {
    log({ ok: false, error_kind: "send_failed", message: error instanceof Error ? error.message : "unknown" });
    return json({ error: "The welcome email couldn't be sent" }, 502);
  }

  log({ ok: true });
  return json({ sent: true });
});

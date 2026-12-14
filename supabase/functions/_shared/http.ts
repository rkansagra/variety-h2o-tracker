// Shared by the Edge Functions: CORS, JSON responses, and a Supabase client that acts as the
// caller (their own login and RLS), never the service-role key.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

// Bearer-token auth (no cookies), so any origin may call them: the web app, Deploy Previews, and
// the Android app's webview all differ.
export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Supabase provides SUPABASE_ANON_KEY on projects with legacy keys and SUPABASE_PUBLISHABLE_KEYS
// (a JSON object of name -> key) on newer ones.
function publicKey(): string {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
  return keys.default ?? Object.values(keys)[0] ?? "";
}

// A client that sends the caller's own Authorization header, so every query runs as them.
export function callerClient(authorization: string) {
  return createClient(Deno.env.get("SUPABASE_URL")!, publicKey(), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// admin-assistant Edge Function: POST { question, history? } -> { answer, toolCalls }.
//
// Runs with the caller's own login, never the service-role key: the database calls go through
// RLS as the signed-in admin, and assistant_require_admin() refuses anyone else before Claude
// is called. Tool calls go over GET, which PostgREST runs in a read-only transaction.
// Secrets: ANTHROPIC_API_KEY (required), ASSISTANT_MODEL (optional, see assistant.ts).
import Anthropic from "npm:@anthropic-ai/sdk@0.131.0";
import { callerClient, corsHeaders, json } from "../_shared/http.ts";
import { DEFAULT_MODEL, runAssistant, validateRequest } from "./assistant.ts";

const TIMEOUT_MS = 60_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const started = Date.now();
  const log = (fields: Record<string, unknown>) =>
    // Tool names, counts, and timings only: no question text, arguments, or results, which can
    // contain customer names.
    console.log(JSON.stringify({ event: "admin_assistant", latency_ms: Date.now() - started, ...fields }));

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in first" }, 401);

  const supabase = callerClient(authorization);

  const { error: adminError } = await supabase.rpc("assistant_require_admin", {}, { get: true });
  if (adminError) {
    log({ ok: false, error_kind: "not_admin" });
    return json({ error: "Only admins can use the assistant" }, 403);
  }

  let request;
  try {
    request = validateRequest(await req.json());
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Bad request" }, 400);
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    log({ ok: false, error_kind: "no_api_key" });
    return json({ error: "The assistant isn't set up yet (no API key)" }, 503);
  }

  const model = Deno.env.get("ASSISTANT_MODEL") || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const result = await runAssistant({
      client: new Anthropic({ apiKey }) as never,
      callRpc: async (rpc, args) => {
        const { data, error } = await supabase.rpc(rpc, args, { get: true }).abortSignal(controller.signal);
        if (error) throw new Error(error.message);
        return Array.isArray(data) ? data : data == null ? [] : [data];
      },
      question: request.question,
      history: request.history,
      model,
      signal: controller.signal,
    });
    log({
      ok: true,
      model,
      stop_reason: result.stopReason,
      iterations: result.iterations,
      tools: result.toolCalls.map((call) => (call.error ? `${call.name}!` : call.name)),
      input_tokens: result.usage.input_tokens,
      output_tokens: result.usage.output_tokens,
    });
    return json({ answer: result.answer, toolCalls: result.toolCalls, stopReason: result.stopReason });
  } catch (error) {
    const timedOut = controller.signal.aborted;
    log({ ok: false, model, error_kind: timedOut ? "timeout" : "error", message: error instanceof Error ? error.name : "unknown" });
    return json({ error: timedOut ? "That took too long. Try a narrower question." : "The assistant hit an error. Try again." }, timedOut ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
});

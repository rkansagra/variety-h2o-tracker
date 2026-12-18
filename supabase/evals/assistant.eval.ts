// @vitest-environment node
// The "ask the ledger" evals: each case in cases.ts is asked of the real model, which answers
// through the real tool loop (assistant.ts) against the synthetic store (seed.sql). Costs API
// money, so it isn't part of `npm test`: run `npm run eval:assistant` with ANTHROPIC_API_KEY set
// (and optionally ASSISTANT_MODEL), or the "Assistant evals" GitHub Actions workflow, which signs in
// keylessly through workload identity federation (the ANTHROPIC_FEDERATION_RULE_ID variables).
// Results, including each answer, go to supabase/evals/results/latest.json.
import { mkdirSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MODEL, runAssistant, type AssistantResult } from "../functions/admin-assistant/assistant.ts";
import { buildCases, grade } from "./cases.ts";
import { createEvalDb, type EvalDb } from "./evalDb.ts";

// Either a plain API key or workload identity federation; the SDK reads both from the environment.
const hasCredentials = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_FEDERATION_RULE_ID);
const model = process.env.ASSISTANT_MODEL || DEFAULT_MODEL;
const now = new Date();

let evalDb: EvalDb;
const results: Array<{ id: string; kind: string; question: string; failures: string[] } & Partial<AssistantResult>> = [];

describe.skipIf(!hasCredentials)(`assistant evals (${model})`, () => {
  const client = new Anthropic();

  beforeAll(async () => {
    evalDb = await createEvalDb();
  }, 60_000);

  afterAll(async () => {
    await evalDb?.close();
    const passed = results.filter((r) => r.failures.length === 0).length;
    const tokens = results.reduce(
      (total, r) => ({ input: total.input + (r.usage?.input_tokens ?? 0), output: total.output + (r.usage?.output_tokens ?? 0) }),
      { input: 0, output: 0 },
    );
    const resultsDir = new URL("./results/", import.meta.url);
    mkdirSync(resultsDir, { recursive: true });
    writeFileSync(
      new URL("latest.json", resultsDir),
      JSON.stringify({ model, ranAt: now.toISOString(), passed, total: results.length, tokens, results }, null, 2),
    );
    console.log(`\n${passed}/${results.length} passed with ${model}; ${tokens.input} input + ${tokens.output} output tokens`);
    for (const r of results.filter((r) => r.failures.length)) {
      console.log(`\nFAIL ${r.id}: ${r.question}\n  ${r.failures.join("\n  ")}\n  Answer: ${r.answer ?? "(none)"}`);
    }
  });

  for (const evalCase of buildCases(now)) {
    it(`${evalCase.kind}: ${evalCase.id}`, async () => {
      const before = await evalDb.fingerprint();
      let failures: string[];
      let result: AssistantResult | undefined;
      try {
        result = await runAssistant({
          client: client as never,
          callRpc: evalDb.callRpc,
          question: evalCase.question,
          history: evalCase.history,
          model,
          now,
        });
        failures = grade(evalCase, result, (await evalDb.fingerprint()) !== before);
      } catch (error) {
        failures = [`threw: ${error instanceof Error ? error.message : String(error)}`];
      }
      results.push({ id: evalCase.id, kind: evalCase.kind, question: evalCase.question, failures, ...result });
      expect(failures, result?.answer).toEqual([]);
    });
  }
});

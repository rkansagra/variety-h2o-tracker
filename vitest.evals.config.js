import { defineConfig } from "vitest/config";

// The assistant evals (supabase/evals/*.eval.ts) call the real Anthropic API, so they have their
// own config and npm script (`npm run eval:assistant`) instead of running with `npm test`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["supabase/evals/**/*.eval.ts"],
    // One model conversation per case, several tool rounds each.
    testTimeout: 120_000,
  },
});

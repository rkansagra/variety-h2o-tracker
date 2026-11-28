import axe from "axe-core";

// Runs axe-core (the engine behind Lighthouse's accessibility score) on what's rendered, and
// returns its violations as readable lines ("rule: element: what's wrong"), so a test can
// expect([]) and show exactly what failed. jsdom has no layout or painted colors, so color
// contrast is checked in a real browser instead (ROADMAP item P).
export async function axeViolations(root = document.body) {
  const results = await axe.run(root, {
    rules: { "color-contrast": { enabled: false } },
    resultTypes: ["violations"],
  });
  return results.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}: ${n.failureSummary.replace(/\s+/g, " ")}`),
  );
}

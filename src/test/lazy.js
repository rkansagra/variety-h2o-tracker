import { expect } from "vitest";
import { waitFor } from "@testing-library/react";

// Most sections load their code when first opened (React.lazy in MainApp). React Router changes
// pages in a transition, so React keeps the previous screen up until that code arrives instead of
// showing "Loading…". Wait for an element of the new screen.
export function sectionLoaded(id) {
  return waitFor(() => expect(document.getElementById(id)).toBeInTheDocument());
}

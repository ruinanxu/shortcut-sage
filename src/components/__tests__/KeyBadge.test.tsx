import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { KeyBadge } from "../KeyBadge";

// Helpers — count keycaps and pull the wrapper aria-label so tests describe
// what users perceive (chord groups + label + separators) instead of inline-style strings.
function keycaps(container: HTMLElement) {
  // Keycaps are the leaf <span>s containing single key labels. Easier:
  // grab everything that contains literal key text and isn't a separator.
  return Array.from(container.querySelectorAll("span")).filter((s) => {
    const txt = s.textContent ?? "";
    return s.children.length === 0 && txt.length > 0 && !["→", "·", "×2"].includes(txt);
  });
}

function ariaLabel(container: HTMLElement) {
  return container.querySelector("[aria-label]")?.getAttribute("aria-label") ?? null;
}

describe("KeyBadge dispatcher", () => {
  // Keep one full snapshot as a regression canary for the chord baseline.
  it("renders single chord (snapshot canary)", () => {
    const { container } = render(<KeyBadge keys={[["Ctrl", "T"]]} pattern="chord" />);
    expect(container.firstChild).toMatchSnapshot();
  });

  it("sequence: renders one keycap per key, → separator between groups, aria reads each chord", () => {
    const { container } = render(
      <KeyBadge keys={[["Ctrl", "K"], ["Ctrl", "S"]]} pattern="sequence" />,
    );
    expect(keycaps(container)).toHaveLength(4);
    expect(container.textContent).toContain("→");
    // Exactly one separator between two groups.
    expect(container.textContent?.match(/→/g)?.length).toBe(1);
    expect(ariaLabel(container)).toMatch(/Ctrl K.*Ctrl S/);
  });

  it("sequence: 3-group leader (Space f f) gets two → separators", () => {
    const { container } = render(
      <KeyBadge keys={[["Space"], ["f"], ["f"]]} pattern="sequence" />,
    );
    expect(keycaps(container)).toHaveLength(3);
    expect(container.textContent?.match(/→/g)?.length).toBe(2);
  });

  it("double-tap: renders the key twice, mid-dot between, ×2 badge", () => {
    const { container } = render(
      <KeyBadge keys={[["Shift"]]} pattern="double_tap" />,
    );
    expect(keycaps(container)).toHaveLength(2);
    expect(container.textContent).toContain("·");
    expect(container.textContent).toContain("×2");
    expect(ariaLabel(container)).toMatch(/Shift/);
  });

  it("infers sequence when pattern omitted and groups > 1 with distinct keys", () => {
    const { container } = render(<KeyBadge keys={[["Ctrl", "K"], ["Ctrl", "S"]]} />);
    expect(container.textContent).toContain("→");
  });

  it("infers double_tap when pattern omitted and same single key repeats", () => {
    const { container } = render(<KeyBadge keys={[["Shift"], ["Shift"]]} />);
    // Renders as double-tap (·) not sequence (→)
    expect(container.textContent).toContain("·");
    expect(container.textContent).toContain("×2");
    expect(container.textContent).not.toContain("→");
  });

  it("falls back to chord rendering for hold pattern", () => {
    const { container } = render(<KeyBadge keys={[["Space"]]} pattern="hold" />);
    expect(container.textContent).not.toContain("→");
    expect(container.textContent).not.toContain("·");
    expect(container.textContent).toContain("Space");
  });
});

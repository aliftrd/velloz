import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PingoMascot, type PingoVariant } from "../components/shared/PingoMascot";

const VARIANTS: PingoVariant[] = [
  "emblem",
  "happy",
  "inspect",
  "vault",
  "sending",
  "celebrate",
  "mock",
  "import",
];

describe("PingoMascot", () => {
  it.each(VARIANTS)("renders pure vector SVG for %s variant without raster images", (variant) => {
    const { container } = render(
      <PingoMascot variant={variant} size={48} label={`Pingo ${variant}`} />,
    );

    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute("width", "48");
    expect(svg).toHaveAttribute("height", "48");
    expect(svg).toHaveAttribute("role", "img");
    expect(svg).toHaveAttribute("aria-label", `Pingo ${variant}`);

    // Strictly vector — never raster <img> or base64 data URI
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("data:image/");
  });
});

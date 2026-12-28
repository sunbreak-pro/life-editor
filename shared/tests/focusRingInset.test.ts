import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * Focus rings are drawn inside the control's edge by one rule in tokens.css
 * (#3176). jsdom neither resolves the custom property nor paints a ring, so
 * this pins the declaration and the class that would undo it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "../src/styles/tokens.css"), "utf8");

const rule =
  /@layer base\s*\{\s*:focus-visible:not\(([^)]*)\)\s*\{\s*--tw-ring-inset:\s*inset;\s*\}\s*\}/.exec(
    css,
  );

function sourceFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx?|css)$/.test(file))
    .map((file) => join(root, file));
}

describe("inset focus ring (#3176)", () => {
  it("turns every :focus-visible ring inward, with three exceptions", () => {
    expect(rule).not.toBeNull();
    const excluded = rule![1].split(",").map((selector) => selector.trim());
    expect(excluded).toEqual([
      'input[type="checkbox"]',
      'input[type="radio"]',
      ".focus-ring-outside",
    ]);
  });

  it.each(["../src", "../../web/src"])(
    "no focus ring in %s carries an offset",
    (root) => {
      const files = sourceFiles(join(here, root));
      expect(files.length).toBeGreaterThan(0);
      const offenders = files.filter((file) =>
        readFileSync(file, "utf8").includes("focus-visible:ring-offset"),
      );
      expect(offenders).toEqual([]);
    },
  );

  // Each of these hides or flips its ring if the class goes missing, and
  // nothing else fails when it does.
  it.each([
    ["src/components/SelectCheckbox.tsx", "focus-ring-outside", 1],
    ["src/components/ColorPicker.tsx", "focus-ring-outside", 1],
    ["src/components/TagPill.tsx", "focus-ring-outside", 1],
    ["src/components/TodoDetailPanel.tsx", '"focus-ring-outside', 1],
    ["src/components/TagHub/TagHubEditBlock.tsx", "focus-ring-outside", 1],
    ["src/components/TagHub/TagQuickEditPopover.tsx", "focus-ring-outside", 2],
    ["src/components/briefing/BriefingView.tsx", "focus-ring-outside", 1],
    ["src/components/timechart/TimechartView.tsx", "focus-ring-outside", 2],
    ["../web/src/wikitag/TagPicker.tsx", "focus-ring-outside", 1],
    ["src/components/TagHub/TagIconPicker.tsx", "ring-2 ring-inset", 1],
    [
      "src/components/materials/SidebarFilterField.tsx",
      "focus-within:ring-inset",
      1,
    ],
  ])("%s keeps %s (%i)", (file, className, count) => {
    const source = readFileSync(join(here, "..", file), "utf8");
    expect(source.split(className).length - 1).toBe(count);
  });
});

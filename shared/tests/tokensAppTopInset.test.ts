import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * --app-top-inset: the top inset of the shell, the drawer and the full-screen
 * sheet. In the upright iOS home-screen app it adds a strip below the status
 * bar, because iOS 26.1+ draws a frosted fade there that reaches into the web
 * view while `env(safe-area-inset-top)` reports 0 (WebKit bug 301994).
 *
 * jsdom resolves neither `env()` nor `@media` / `@supports`, so whether the
 * strip clears the fade is a real-device check. What is pinned here is the
 * shape that keeps the strip OUT of everywhere else: the default is the bare
 * inset, and the extra pixels live only under standalone + portrait + the
 * iOS-only `-webkit-touch-callout` feature query.
 */

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "../src/styles/tokens.css"), "utf8");

/** Body of the block that opens with `opener`, brace-counted. */
const blockAfter = (opener: RegExp): string => {
  const m = opener.exec(css);
  if (m === null) return "";
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < css.length && depth > 0) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") depth -= 1;
    i += 1;
  }
  return css.slice(start, i - 1);
};

describe("--app-top-inset (tokens.css)", () => {
  it("defaults to the bare status bar inset on :root", () => {
    expect(css).toMatch(
      /:root\s*\{\s*--app-top-inset:\s*env\(safe-area-inset-top\);\s*\}/,
    );
  });

  it("adds the strip only in the upright iOS home-screen app", () => {
    const media = blockAfter(
      /@media\s*\(display-mode:\s*standalone\)\s*and\s*\(orientation:\s*portrait\)\s*\{/,
    );
    expect(media).toMatch(/@supports\s*\(-webkit-touch-callout:\s*none\)/);
    expect(media).toMatch(
      /--app-top-inset:\s*calc\(env\(safe-area-inset-top\)\s*\+\s*32px\)/,
    );
  });

  it("declares the strip nowhere else", () => {
    const hits = css.match(/--app-top-inset:\s*calc\(/g) ?? [];
    expect(hits).toHaveLength(1);
  });
});

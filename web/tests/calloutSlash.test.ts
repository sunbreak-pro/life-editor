import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { buildSlashItems, filterSlashItems } from "../src/notes/slashCommand";
import type { SlashMenuLabels } from "../src/notes/slashCommand";
import { CALLOUT_COLORS, createCalloutNode } from "../src/notes/calloutNode";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";

/*
 * #3148 — the callout in the "/" menu, and the rules that draw one. Where the
 * callout lands is pinned in calloutEdits.test.ts.
 */

/** The labels the app passes, so a query is tried against the real words. */
function labelsOf(catalog: typeof en | typeof ja): SlashMenuLabels {
  return {
    ...catalog.blockMenu.turnIntoItems,
    image: catalog.attachment.insertImage,
    file: catalog.attachment.insertFile,
    empty: catalog.blockMenu.noMatch,
  };
}

describe("the slash menu's callout (#3148)", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  /** An editor holding `line`, with the typed query picked from the menu. */
  function pick(line: string): Editor {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const made = new Editor({
      element,
      extensions: [
        StarterKit.configure({ trailingNode: false }),
        createCalloutNode({ labels: { openPicker: "Pick" } }),
      ],
      content: `<p>${line}</p>`,
    });
    editor = made;
    buildSlashItems(labelsOf(en))
      .find((i) => i.id === "callout")
      ?.command({
        editor: made,
        range: { from: 1 + line.indexOf("/"), to: 1 + line.length },
      });
    return made;
  }

  it("sits between the lists and the table, named in both languages", () => {
    const ids = buildSlashItems(labelsOf(en)).map((i) => i.id);
    expect(
      ids.slice(ids.indexOf("taskList"), ids.indexOf("table") + 1),
    ).toEqual(["taskList", "callout", "table"]);
    const title = (catalog: typeof en | typeof ja) =>
      buildSlashItems(labelsOf(catalog)).find((i) => i.id === "callout")?.title;
    expect(title(en)).toBe("Callout");
    expect(title(ja)).toBe("コールアウト");
  });

  it("is found by each of its names, in either language", () => {
    for (const catalog of [en, ja]) {
      const items = buildSlashItems(labelsOf(catalog));
      for (const query of [
        "callout",
        "囲み",
        "かこみ",
        "ソースブロック",
        "source",
      ]) {
        expect(
          filterSlashItems(items, query).map((i) => i.id),
          query,
        ).toEqual(["callout"]);
      }
    }
  });

  it("turns the typed line into a callout, and one Undo takes it back", () => {
    const made = pick("/callout");
    expect(made.getJSON().content).toEqual([
      {
        type: "callout",
        attrs: {
          iconName: "Lightbulb",
          color: "default",
          emoji: "💡",
          showIcon: true,
        },
        content: [{ type: "paragraph" }],
      },
    ]);
    made.commands.undo();
    expect(made.getJSON().content?.map((n) => n.type)).toEqual(["paragraph"]);
    expect(made.getText()).toBe("/callout");
  });

  it("keeps the words before the query and goes below them", () => {
    const made = pick("note /callout");
    expect(made.getJSON().content?.map((n) => n.type)).toEqual([
      "paragraph",
      "callout",
    ]);
    expect(made.state.doc.firstChild?.textContent).toBe("note ");
  });
});

/*
 * Source text, because jsdom has no layout. The values are the ones decided in
 * #3148 on the prototype.
 */
describe("the callout's look (#3148)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const read = (path: string) =>
    readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");
  const css = read("../src/index.css");

  function rule(selector: string): string {
    const start = css.indexOf(`${selector} {`);
    expect(start, `no rule matching \`${selector}\``).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("}", start));
  }
  const CALLOUT = ".note-editor .ProseMirror .note-callout";

  it("is a rounded box without a band on its left", () => {
    const box = rule(CALLOUT);
    expect(box).toMatch(/border-radius:\s*0\.5rem;/);
    expect(box).toMatch(/padding:\s*0\.75rem 1rem;/);
    expect(box).toMatch(/margin:\s*0\.5em 0;/);
    expect(box).toMatch(/gap:\s*0\.625rem;/);
    expect(box).not.toMatch(/border-left|border-inline/);
    expect(rule(`${CALLOUT}__glyph`)).toMatch(/font-size:\s*1\.125rem;/);
  });

  it("gives the emoji and the plus that stands for none one width", () => {
    const width = /min-width:\s*([\d.]+)rem;/.exec(rule(`${CALLOUT}__emoji`));
    // Segoe UI Emoji advances 1.37 of the glyph's 1.125rem.
    expect(Number(width?.[1])).toBeGreaterThanOrEqual(1.37 * 1.125);
    expect(rule(`${CALLOUT}__emoji[data-empty]`)).not.toMatch(/width|padding/);
  });

  it("mixes 12% of each colour's tone into the page", () => {
    const tones = Object.fromEntries(
      CALLOUT_COLORS.map((color) => [
        color,
        /--note-callout-tone:\s*var\((--[\w-]+)\)/.exec(
          rule(
            color === "default" ? CALLOUT : `${CALLOUT}[data-color="${color}"]`,
          ),
        )?.[1],
      ]),
    );
    expect(tones).toEqual({
      default: "--color-text-primary",
      blue: "--color-info",
      green: "--color-success",
      yellow: "--color-warning",
      purple: "--color-lumen-callout-purple",
      red: "--color-danger",
    });
    expect(css).toMatch(
      /color-mix\(\s*in srgb,\s*var\(--note-callout-tone\) 12%,\s*var\(--color-bg-primary\)\s*\)/,
    );
    expect(read("../../shared/src/styles/tokens.css")).toMatch(
      /--color-lumen-callout-purple:\s*#8b5cf6;/,
    );
  });
});

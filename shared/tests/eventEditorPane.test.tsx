import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { useRef, useState, type ReactNode } from "react";
import {
  EventEditorPane,
  ResponsiveDetailFrame,
  type EventEditorItem,
  type EventEditorLabels,
} from "../src/components";
import { CARD_BTN_TAP, WRAP_BTN_TAP } from "../src/components/styleTokens";

/*
 * tokens.css read as values, for the disabled Save's contrast (#3203). Comments
 * are dropped first because they quote token names, and line endings are
 * normalized because a Windows checkout reads CRLF.
 */
const tokensCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/styles/tokens.css"),
  "utf8",
)
  .replace(/\r\n/g, "\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

type Rgb = readonly [number, number, number];

const disabledTokens = (() => {
  const body = (re: RegExp, what: string): string => {
    const m = re.exec(tokensCss);
    if (!m) throw new Error(`tokens.css has no ${what} block`);
    return m[1];
  };
  // The first dark block is the token one; a later one only sets color-scheme.
  const blocks = {
    light: body(/:root,\s*\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/, "light"),
    dark: body(/\n\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/, "dark"),
  };
  const theme = body(/@theme\s*\{([\s\S]*?)\n\}/, "@theme");

  const declared = (block: string, token: string): string | undefined =>
    new RegExp(`(?<![\\w-])${token}\\s*:\\s*([^;]+);`).exec(block)?.[1].trim();

  const resolve = (token: string, mode: "light" | "dark"): Rgb => {
    // A dark value overrides the light one; @theme maps the lumen-* names.
    const value =
      (mode === "dark" ? declared(blocks.dark, token) : undefined) ??
      declared(blocks.light, token) ??
      declared(theme, token);
    if (!value) throw new Error(`tokens.css does not define ${token}`);
    return parse(value.replace(/\s+/g, " "), mode);
  };

  const parse = (value: string, mode: "light" | "dark"): Rgb => {
    const hex = /^#([0-9a-fA-F]{6})$/.exec(value);
    if (hex) {
      return [0, 2, 4].map((at) =>
        parseInt(hex[1].slice(at, at + 2), 16),
      ) as unknown as Rgb;
    }
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (ref) return resolve(ref[1], mode);
    // CSS Color 5: srgb interpolation is linear on the encoded channels.
    const mix =
      /^color-mix\( ?in srgb, ?var\((--[\w-]+)\) (\d+(?:\.\d+)?)%, ?var\((--[\w-]+)\) ?\)$/.exec(
        value,
      );
    if (mix) {
      const p = Number(mix[2]) / 100;
      const a = resolve(mix[1], mode);
      const b = resolve(mix[3], mode);
      return [0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)) as unknown as Rgb;
    }
    throw new Error(`cannot read the colour "${value}"`);
  };

  return { resolve };
})();

/** WCAG 2.x contrast ratio of two sRGB colours (channels 0–255). */
function contrast(a: Rgb, b: Rgb): number {
  const luminance = (c: Rgb): number => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/*
 * EventEditorPane — the selected-event editor.
 *
 * Issue 017 / #279 action gating: both kinds offer Delete. For a routine item
 * the host routes it into the this/future/all scope dialog, whose "this only"
 * performs a revival-safe Dismiss — the only way to skip one day since #3013
 * took 「この日はスキップ」 out of the pane.
 *
 * #628 (ユーザー裁定 D-20260810-sched-1 = A): every field is a draft and the
 * save button is the ONLY commit. Blur writes nothing, the date's old unmount
 * flush is gone, and one press sends one patch carrying everything that moved
 * — a routine occurrence's scope dialog must not be asked twice for a single
 * gesture (#553).
 */

const LABELS: EventEditorLabels = {
  title: "Title",
  date: "Date",
  startDate: "Start date",
  endDate: (days) => (days > 1 ? `End date (${days} days)` : "End date"),
  allDay: "All-day",
  startTime: "Start",
  endTime: "End",
  memo: "Memo",
  save: "Save",
  originRoutine: "Generated from routine",
  delete: "Delete",
};

const routineItem: EventEditorItem = {
  id: "r1",
  title: "Gym",
  date: "2026-07-30",
  isAllDay: false,
  startTime: "19:00",
  endTime: "20:30",
  memo: "",
  isRoutine: true,
};

const manualItem: EventEditorItem = {
  ...routineItem,
  id: "m1",
  title: "Dentist",
  isRoutine: false,
};

/**
 * #893 folded the pane's props into bundles (`handlers` / `options` /
 * `repeat`). The cases below still describe their setup in flat terms and are
 * unchanged from before that refactor — the folding happens here, which is
 * what keeps "same cases, same assertions, still green" a usable
 * no-behaviour-change proof.
 */
function renderPane(
  item: EventEditorItem,
  props?: {
    labels?: EventEditorLabels;
    tagSlot?: ReactNode;
    onDirtyChange?: (dirty: boolean) => void;
    canEditDate?: boolean;
    canEditAllDay?: boolean;
    /** #998: render the narrow sheet's Event -> Todo action. */
    convert?: boolean;
    /** #1374: render the reminder field. */
    reminder?: boolean;
    /** #1664: lay the fields out in two columns (Desktop). */
    twoColumn?: boolean;
  },
) {
  const fns = {
    onSave: vi.fn(),
    onDelete: vi.fn(),
  };
  const onConvert = vi.fn();
  render(
    <EventEditorPane
      item={item}
      labels={props?.labels ?? LABELS}
      handlers={{ ...fns, onDirtyChange: props?.onDirtyChange }}
      options={{
        canEditDate: props?.canEditDate,
        canEditAllDay: props?.canEditAllDay,
      }}
      convert={props?.convert ? { label: CONVERT_LABEL, onConvert } : undefined}
      reminder={props?.reminder ? REMINDER_BUNDLE : undefined}
      tagSlot={props?.tagSlot}
      twoColumn={props?.twoColumn}
    />,
  );
  return { ...fns, onConvert };
}

/** #998: the narrow sheet's Event -> Todo action. */
const CONVERT_LABEL = "Convert to Todo";
const convertButton = () => screen.getByRole("button", { name: CONVERT_LABEL });

const saveButton = () => screen.getByRole("button", { name: "Save" });

describe("EventEditorPane — Issue 017 / #279 action gating", () => {
  it("shows Delete for a routine item (#279 scope dialog entry)", () => {
    const { onDelete } = renderPane(routineItem);
    const del = screen.getByText("Delete");
    expect(del).toBeInTheDocument();
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledWith("r1");
  });

  it("shows Delete for a manual item", () => {
    renderPane(manualItem);
    expect(screen.getByText("Delete")).toBeInTheDocument();
  });

  // #3013: one day off is the delete dialog's 「この予定のみ」 now.
  it.each([
    ["routine", routineItem],
    ["manual", manualItem],
  ])("offers no 「この日はスキップ」 on a %s item", (_kind, item) => {
    renderPane(item);
    expect(screen.queryByText(/skip/i)).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).not.toContain(
      "Skip this day",
    );
  });
});

describe("EventEditorPane — Delete sits in the save row (#2080)", () => {
  /*
   * The save footer is pinned (#995 / #1728); the delete used to sit above it
   * at the end of the fields, so it scrolled out of view while Save stayed.
   * Same row now: Delete at the left end, Save at the right.
   */
  it("puts Delete first and Save last in the footer row", () => {
    renderPane(manualItem);
    const footer = saveButton().closest("[data-editor-footer]") as HTMLElement;
    const del = screen.getByRole("button", { name: "Delete" });
    expect(del.parentElement).toBe(footer);
    expect(footer.firstElementChild).toBe(del);
    // #3166: Save ends the row from inside the commit cluster. #2936: the
    // right-hand side is pushed by its own `ml-auto`, not by an `mr-auto` on
    // Delete — the convert sits beside Delete.
    const commit = footer.lastElementChild as HTMLElement;
    expect(commit).toHaveAttribute("data-detail-footer-commit");
    expect(commit.lastElementChild).toBe(saveButton());
    expect(commit.className).toContain("ml-auto");
  });

  it("keeps the routine path on the same button and the same handler", () => {
    const { onDelete } = renderPane(routineItem);
    const del = screen.getByRole("button", { name: "Delete" });
    expect(del.parentElement).toBe(
      saveButton().closest("[data-editor-footer]"),
    );
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledWith("r1");
  });

  it("draws Delete at the one control height on narrow only (#3215)", () => {
    renderPane(manualItem);
    const del = screen.getByRole("button", { name: "Delete" });
    expect(del).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(del).not.toHaveClass("max-md:min-h-11");
    expect(del).not.toHaveClass("min-h-11");
  });
});

/*
 * #2407 — the prototype's footer: Delete / Cancel / Save. The pane never closes
 * itself; Cancel hands the press to the host, whose close runs the
 * unsaved-draft question (the guard is pinned in scheduleOverlayHost.test.tsx).
 */
describe("EventEditorPane — Cancel in the save row (#2407)", () => {
  function renderWithCancel(onCancel = vi.fn()) {
    const onSave = vi.fn();
    render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave, onDelete: vi.fn() }}
        cancel={{ label: "Cancel", onCancel }}
      />,
    );
    return { onCancel, onSave };
  }
  const cancelButton = () => screen.getByRole("button", { name: "Cancel" });

  it("sits between Delete and Save, in one cluster with Save (#3166)", () => {
    renderWithCancel();
    const commit = saveButton().parentElement as HTMLElement;
    expect(commit).toHaveAttribute("data-detail-footer-commit");
    expect(Array.from(commit.children)).toEqual([cancelButton(), saveButton()]);
    expect(commit.previousElementSibling).toBe(
      screen.getByRole("button", { name: "Delete" }),
    );
  });

  it("is pressable with nothing pending, and writes nothing", () => {
    const { onCancel, onSave } = renderWithCancel();
    // Save is off on a clean draft; Cancel is not — it still closes.
    expect(saveButton()).toBeDisabled();
    expect(cancelButton()).not.toBeDisabled();
    fireEvent.click(cancelButton());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not save a pending draft on the way out", () => {
    const { onCancel, onSave } = renderWithCancel();
    fireEvent.change(screen.getByDisplayValue("Dentist"), {
      target: { value: "Dentist (moved)" },
    });
    fireEvent.click(cancelButton());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("draws Cancel at the one control height on narrow only (#3215)", () => {
    renderWithCancel();
    expect(cancelButton()).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(cancelButton()).not.toHaveClass("max-md:min-h-11");
    expect(cancelButton()).not.toHaveClass("min-h-11");
  });

  it("draws no Cancel without the bundle", () => {
    renderPane(manualItem);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});

describe("EventEditorPane — the body does not name the kind (#1044)", () => {
  it("drops the manual item's 「予定」 chip", () => {
    // It moved to a one-glyph cue in the frame's header. The body saying it a
    // second time was the duplication the Issue is about.
    renderPane(manualItem);
    expect(screen.queryByText("Event")).toBeNull();
  });

  it("keeps a routine occurrence's provenance", () => {
    // 「ルーチンから生成」 is not a KIND — it is where this row came from, and
    // it carries a detail (「月・水・金」) no glyph can hold. The deletion above
    // must not take it along.
    renderPane(routineItem);
    expect(screen.getByText(/Generated from routine/)).toBeInTheDocument();
  });
});

describe("EventEditorPane — Event -> Todo entry (#998)", () => {
  it("renders the action when the host supplies the bundle", () => {
    renderPane(manualItem, { convert: true });
    expect(convertButton()).toBeInTheDocument();
  });

  it("hands the id to the host on press", () => {
    const { onConvert } = renderPane(manualItem, { convert: true });
    fireEvent.click(convertButton());
    expect(onConvert).toHaveBeenCalledTimes(1);
    expect(onConvert).toHaveBeenCalledWith("m1");
  });

  it("renders nothing without it — Desktop keeps its bubble", () => {
    renderPane(manualItem);
    expect(screen.queryByRole("button", { name: CONVERT_LABEL })).toBeNull();
  });

  it("stays ENABLED on a routine occurrence and hands the id to the host", () => {
    // The host asks this / following / all and then converts (#2934), so the
    // press has to reach it. A future "just disable it for routines" fails here.
    const { onConvert } = renderPane(routineItem, { convert: true });
    expect(convertButton()).toBeEnabled();
    fireEvent.click(convertButton());
    expect(onConvert).toHaveBeenCalledWith("r1");
  });

  /*
   * #2936: the convert left its full-width outlined row under the columns for
   * the footer, beside Delete — the row stretched one secondary action across
   * the whole Desktop panel.
   */
  it("sits in the footer beside Delete, with no row of its own (#2936)", () => {
    const { container } = render(
      <EventEditorPane
        item={manualItem}
        labels={{ ...LABELS, heading: "Edit event" }}
        handlers={{ onSave: vi.fn(), onDelete: vi.fn() }}
        convert={{ label: CONVERT_LABEL, onConvert: vi.fn() }}
        cancel={{ label: "Cancel", onCancel: vi.fn() }}
        twoColumn
      />,
    );
    const footer = container.querySelector("[data-editor-footer]");
    expect(convertButton().parentElement).toBe(footer);
    // #3166: Cancel and Save ride the row as one cluster.
    const commit = footer!.querySelector("[data-detail-footer-commit]")!;
    expect(Array.from(footer!.children)).toEqual([
      screen.getByRole("button", { name: "Delete" }),
      convertButton(),
      commit,
    ]);
    expect(Array.from(commit.children).map((el) => el.textContent)).toEqual([
      "Cancel",
      "Save",
    ]);
    expect(convertButton().className).not.toContain("w-full");
    // Band, the two columns, the footer — nothing full width in between.
    const fields = footer!.parentElement!;
    expect(Array.from(fields.children)).toEqual([
      screen.getByRole("heading", { name: "Edit event" }),
      container.querySelector('[data-editor-column="identity"]')!
        .parentElement,
      footer,
    ]);
  });
});

/*
 * #2936 — the kind band and the uncaptioned name. The band names the dialog
 * inside the frame, so a screen reader hears 「予定の編集」 once rather than
 * the frame's 「予定の詳細」 as well.
 */
describe("EventEditorPane — the kind band (#2936)", () => {
  it("opens on a band that names the kind, with its icon hidden", () => {
    renderPane(manualItem, { labels: { ...LABELS, heading: "Edit event" } });
    const band = screen.getByRole("heading", { name: "Edit event" });
    expect(band.tagName).toBe("H2");
    expect(band).toHaveAttribute("data-detail-kind", "event");
    expect(band.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(band.className).toContain("bg-lumen-chip-event-bg");
    // Above everything else in the pane.
    expect(band.parentElement!.firstElementChild).toBe(band);
    expect(
      band.compareDocumentPosition(screen.getByLabelText("Title")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("draws no band unless the host names it", () => {
    renderPane(manualItem);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("draws no 「タイトル」 caption over the name", () => {
    renderPane(manualItem);
    expect(screen.getByLabelText("Title").tagName).toBe("INPUT");
    expect(screen.queryByText("Title")).toBeNull();
  });

  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("names the dialog by the band alone on %s", (_name, wide) => {
    render(
      <ResponsiveDetailFrame
        wide={wide}
        open
        title="Event details"
        closeLabel="Close"
        onClose={() => {}}
      >
        <EventEditorPane
          item={manualItem}
          labels={{ ...LABELS, heading: "Edit event" }}
          handlers={{ onSave: vi.fn() }}
          cancel={{ label: "Cancel", onCancel: vi.fn() }}
        />
      </ResponsiveDetailFrame>,
    );
    const dialog = screen.getByRole("dialog", { name: "Edit event" });
    expect(within(dialog).queryByText("Event details")).toBeNull();
    expect(within(dialog).getAllByRole("heading")).toHaveLength(1);
  });

  it("keeps the frame's own name for a body without a band", () => {
    render(
      <ResponsiveDetailFrame
        wide
        open
        title="Event details"
        closeLabel="Close"
        onClose={() => {}}
      >
        <EventEditorPane
          item={manualItem}
          labels={LABELS}
          handlers={{ onSave: vi.fn() }}
        />
      </ResponsiveDetailFrame>,
    );
    screen.getByRole("dialog", { name: "Event details" });
  });
});

/*
 * #2031: the narrow sheet's Duplicate. The host decides how many entries
 * there are (two when the event has tags — #2005); the pane draws each and
 * hands the id back.
 */
describe("EventEditorPane — Duplicate entries (#2031)", () => {
  function renderWithDuplicate(
    entries: Array<{ key: string; label: string }> | null,
  ) {
    const calls: Array<[string, string]> = [];
    render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn() }}
        duplicate={
          entries
            ? {
                entries: entries.map((e) => ({
                  ...e,
                  onDuplicate: (id: string) => calls.push([e.key, id]),
                })),
              }
            : undefined
        }
      />,
    );
    return calls;
  }

  it("draws one button per entry and hands the id to the one pressed", () => {
    const calls = renderWithDuplicate([
      { key: "withTags", label: "Duplicate with tags" },
      { key: "withoutTags", label: "Duplicate without tags" },
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate without tags" }),
    );
    expect(calls).toEqual([["withoutTags", "m1"]]);
    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate with tags" }),
    );
    expect(calls).toEqual([
      ["withoutTags", "m1"],
      ["withTags", "m1"],
    ]);
  });

  it("floors the buttons at the one control height, since a label may wrap (#3215)", () => {
    renderWithDuplicate([{ key: "duplicate", label: "Duplicate" }]);
    const button = screen.getByRole("button", { name: "Duplicate" });
    expect(button).toHaveClass(...WRAP_BTN_TAP.split(" "));
    expect(button).not.toHaveClass("max-md:min-h-11");
  });

  it("renders nothing without the bundle — Desktop keeps its bubble", () => {
    renderWithDuplicate(null);
    expect(screen.queryByRole("button", { name: /Duplicate/ })).toBeNull();
  });
});

describe("EventEditorPane — save button is the only commit (#628)", () => {
  it("starts clean: the button is disabled and says so", () => {
    renderPane(manualItem);
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps the disabled Save in a paler accent with a readable label (#3167, #3203)", () => {
    /*
     * jsdom loads no stylesheet, so the look itself is not observable here —
     * the assertion is on the lever. #1803's grey recess made the idle Save
     * look like the outlined Cancel beside it; #3167 keeps the hue, and a
     * hover must not repaint the dead button in the hover shade. #3203 pales
     * the fill only: an opacity on the whole button fades the label with it.
     */
    renderPane(manualItem);
    const classes = saveButton().className.split(/\s+/);

    expect(classes).toContain("bg-lumen-accent");
    expect(classes).toContain("disabled:bg-lumen-accent-disabled");
    expect(classes).toContain("disabled:text-lumen-text");
    expect(classes).toContain("disabled:hover:bg-lumen-accent-disabled");
    expect(classes.filter((c) => c.includes("opacity"))).toEqual([]);
    expect(classes).not.toContain("disabled:bg-lumen-surface-sunken");
  });

  it("measures the disabled Save's label at 4.5:1 or more in both themes (#3203)", () => {
    /*
     * jsdom resolves no custom properties, so the ratio is computed from
     * tokens.css the way tokensLightContrast.test.ts does, starting from the
     * classes the rendered button carries — a class swapped for another token
     * is measured too. The fill is a color-mix, so the mix is done here.
     */
    renderPane(manualItem);
    const classes = saveButton().className.split(/\s+/);
    const fillClass = classes.find((c) => c.startsWith("disabled:bg-"));
    const labelClass = classes.find((c) => c.startsWith("disabled:text-"));
    expect(fillClass).toBeDefined();
    expect(labelClass).toBeDefined();
    const fillToken = `--color-${fillClass!.slice("disabled:bg-".length)}`;
    const labelToken = `--color-${labelClass!.slice("disabled:text-".length)}`;

    for (const theme of ["light", "dark"] as const) {
      const fill = disabledTokens.resolve(fillToken, theme);
      const label = disabledTokens.resolve(labelToken, theme);
      const accent = disabledTokens.resolve("--color-accent", theme);
      const panel = disabledTokens.resolve("--color-bg-secondary", theme);

      expect(
        contrast(label, fill),
        `${theme} label on fill`,
      ).toBeGreaterThanOrEqual(4.5);
      // Told apart from the enabled Save by the fill, as #3167's fade was.
      expect(
        contrast(fill, accent),
        `${theme} fill vs enabled`,
      ).toBeGreaterThanOrEqual(2);
      // Still a filled button on the panel, not a hole in it.
      expect(
        contrast(fill, panel),
        `${theme} fill vs panel`,
      ).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("writes nothing on blur — the draft just waits", () => {
    const { onSave } = renderPane(manualItem, { canEditDate: true });
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Dentist checkup" } });
    fireEvent.blur(title);
    const memo = screen.getByLabelText("Memo");
    fireEvent.change(memo, { target: { value: "bring the card" } });
    fireEvent.blur(memo);
    const date = screen.getByLabelText("Start date");
    fireEvent.change(date, { target: { value: "2026-08-03" } });
    fireEvent.blur(date);
    const start = screen.getByLabelText("Start");
    fireEvent.change(start, { target: { value: "20:00" } });
    fireEvent.blur(start);
    // Not one write so far — that was the whole point of the change.
    expect(onSave).not.toHaveBeenCalled();
    // …and the pane says so out loud, rather than leaving "did that stick?"
    // to the user's imagination.
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("commits every changed field in ONE patch when pressed", () => {
    const { onSave } = renderPane(manualItem, {
      canEditDate: true,
      canEditAllDay: true,
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist checkup" },
    });
    fireEvent.change(screen.getByLabelText("Memo"), {
      target: { value: "bring the card" },
    });
    fireEvent.change(screen.getByLabelText("Start date"), {
      target: { value: "2026-08-03" },
    });
    // Grabbed before the change: typing opens the option list, which carries
    // the same accessible name.
    const start = screen.getByLabelText("Start");
    fireEvent.change(start, { target: { value: "20:00" } });
    fireEvent.blur(start);
    fireEvent.click(saveButton());
    // ONE call: a routine occurrence's scope dialog (#279) is raised per write,
    // so a save that fanned out into four would ask four times.
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("m1", {
      title: "Dentist checkup",
      memo: "bring the card",
      date: "2026-08-03",
      // The pair travels together even though only the start moved (#553): the
      // range is one value, and half of it would leave the host guessing.
      // 19:00-20:30 is 90 minutes, and #1833 keeps that whatever direction the
      // start moves — the end used to stay at 20:30 here, quietly cutting the
      // event to half an hour.
      startTime: "20:00",
      endTime: "21:30",
    });
  });

  it("sends only what changed, and goes quiet once the item catches up", () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Memo"), {
      target: { value: "bring the card" },
    });
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledWith("m1", { memo: "bring the card" });
    // The host's write lands and comes back as new props: the draft now agrees
    // with the item, so the button falls back to disabled.
    rerender(
      <EventEditorPane
        item={{ ...manualItem, memo: "bring the card" }}
        labels={LABELS}
        handlers={{ onSave }}
      />,
    );
    expect(saveButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("stays disabled — and silent — while nothing has changed", () => {
    const { onSave } = renderPane(manualItem);
    fireEvent.click(saveButton());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not treat a typed-then-reverted field as pending", () => {
    renderPane(manualItem);
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Dentis" } });
    expect(saveButton()).toBeEnabled();
    fireEvent.change(title, { target: { value: "Dentist" } });
    // Back to the stored value: pressing now would write nothing, so the
    // control must not be pressable (#434 S-1).
    expect(saveButton()).toBeDisabled();
  });

  it("saves on Enter in the title (IME composition excepted)", () => {
    const { onSave } = renderPane(manualItem);
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Dentist checkup" } });
    // A composition-confirming Enter is the IME accepting 漢字, not a command.
    fireEvent.keyDown(title, { key: "Enter", isComposing: true });
    expect(onSave).not.toHaveBeenCalled();
    // #737: WebKit — the project's main target — reports that same confirming
    // Enter with `isComposing: false` and keyCode 229. Reading only the flag
    // let exactly the worst keypress through.
    fireEvent.keyDown(title, { key: "Enter", keyCode: 229 });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(title, { key: "Enter" });
    expect(onSave).toHaveBeenCalledWith("m1", { title: "Dentist checkup" });
  });

  it("drops the pending draft on unmount instead of flushing it (#628)", () => {
    const onSave = vi.fn();
    const { unmount } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave }}
        options={{ canEditDate: true }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Start date"), {
      target: { value: "2026-08-03" },
    });
    // The date used to flush itself on unmount, because blur was the commit and
    // Esc fires none. Under "the button is the only commit" that flush would be
    // a second, invisible write path — the host guards the close instead.
    unmount();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("EventEditorPane — external updates while editing (#628)", () => {
  /** A Realtime push / another device rewriting the row under the editor. */
  const rerenderWith = (
    rerender: (ui: React.ReactElement) => void,
    next: EventEditorItem,
    onSave = vi.fn(),
  ) =>
    rerender(
      <EventEditorPane item={next} labels={LABELS} handlers={{ onSave }} />,
    );

  it("follows the item on fields the user has not touched", () => {
    const { rerender } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn() }}
      />,
    );
    rerenderWith(rerender, { ...manualItem, title: "Dentist (moved)" });
    // Seed the draft once and this shows the stale title while claiming to be
    // unsaved — and saving would push the old value back over the remote one.
    expect(screen.getByLabelText("Title")).toHaveValue("Dentist (moved)");
    expect(saveButton()).toBeDisabled();
  });

  it("keeps the user's own edit when a different field changes remotely", () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Memo"), {
      target: { value: "bring the card" },
    });
    rerenderWith(rerender, { ...manualItem, title: "Dentist (moved)" }, onSave);
    expect(screen.getByLabelText("Memo")).toHaveValue("bring the card");
    expect(screen.getByLabelText("Title")).toHaveValue("Dentist (moved)");
    fireEvent.click(saveButton());
    // Only the field the user actually typed in is written — the remote title
    // is not quietly reverted on its way past.
    expect(onSave).toHaveBeenCalledWith("m1", { memo: "bring the card" });
  });

  it("goes clean when the remote change matches what was typed", () => {
    const { rerender } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn() }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist checkup" },
    });
    expect(saveButton()).toBeEnabled();
    rerenderWith(rerender, { ...manualItem, title: "Dentist checkup" });
    expect(saveButton()).toBeDisabled();
  });
});

describe("EventEditorPane — dirty reporting for the close guard (#628)", () => {
  it("reports the pending draft, and takes it back when it is undone", () => {
    const onDirtyChange = vi.fn();
    renderPane(manualItem, { onDirtyChange });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist checkup" },
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist" },
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("clears the flag on unmount so a closed editor cannot stay 'dirty'", () => {
    const onDirtyChange = vi.fn();
    const { unmount } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{
          onSave: vi.fn(),
          onDirtyChange,
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist checkup" },
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    unmount();
    // A host parking this in a ref would otherwise confirm-on-close forever,
    // for a draft that no longer exists.
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});

describe("EventEditorPane — date + all-day (#469 → #628 drafts)", () => {
  it("never counts a cleared date as a change", () => {
    const { onSave } = renderPane(manualItem, { canEditDate: true });
    const date = screen.getByLabelText("Start date");
    // A cleared input reports "" — never save that as a day.
    fireEvent.change(date, { target: { value: "" } });
    expect(saveButton()).toBeDisabled();
    fireEvent.click(saveButton());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("puts the stored day back when the field is left empty", () => {
    renderPane(manualItem, { canEditDate: true });
    const date = screen.getByLabelText("Start date");
    fireEvent.change(date, { target: { value: "" } });
    // Blank on screen + "Saved" beside the button is the pane showing one thing
    // and meaning another; the empty box is what has to give.
    fireEvent.blur(date);
    expect(date).toHaveValue("2026-07-30");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("commits a date once no matter how many segment steps it took", () => {
    const { onSave } = renderPane(manualItem, { canEditDate: true });
    const date = screen.getByLabelText("Start date");
    // A date input steps its value once per arrow press on a segment, each a
    // complete value; typing a year walks through 2 / 20 / 202 on the way to
    // 2026. Only the last one is the answer.
    fireEvent.change(date, { target: { value: "0002-08-03" } });
    fireEvent.change(date, { target: { value: "0020-08-03" } });
    fireEvent.change(date, { target: { value: "2026-08-03" } });
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("m1", { date: "2026-08-03" });
  });

  it("renders the date read-only and hides the switch when not permitted", () => {
    renderPane(manualItem);
    expect(screen.getByLabelText("Start date")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("End date")).toHaveAttribute("readonly");
    expect(screen.queryByRole("switch")).toBeNull();
  });

  /*
   * #3181 — the last day beside the first. The field's own rules are
   * dateSpanFields's; here, what one save press sends for the pair.
   */
  describe("the day it ends on (#3181)", () => {
    const busItem: EventEditorItem = {
      ...manualItem,
      startTime: "22:30",
      endTime: "07:10",
      endDate: "2026-07-31",
    };
    const endDay = () => screen.getByLabelText(/^End date/);
    const setDay = (field: HTMLElement, value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    };
    const setup = (item: EventEditorItem) =>
      renderPane(item, { canEditDate: true, canEditAllDay: true });

    it("opens clean on an event of several days", () => {
      setup(busItem);
      expect(screen.getByLabelText("End date (2 days)")).toHaveValue(
        "2026-07-31",
      );
      expect(screen.getByLabelText("End")).toHaveValue("07:10");
      expect(saveButton()).toBeDisabled();
    });

    it("gives a one-day event a last day, and sends nothing else", () => {
      const { onSave } = setup(manualItem);
      setDay(endDay(), "2026-08-02");
      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledWith("m1", { endDate: "2026-08-02" });
    });

    it("names no end date when a one-day event moves", () => {
      const { onSave } = setup(manualItem);
      setDay(screen.getByLabelText("Start date"), "2026-08-03");
      fireEvent.click(saveButton());
      expect(Object.keys(onSave.mock.calls[0][1])).toEqual(["date"]);
    });

    it("sends both days when the first of several moves", () => {
      const { onSave } = setup(busItem);
      setDay(screen.getByLabelText("Start date"), "2026-07-28");
      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledWith("m1", {
        date: "2026-07-28",
        endDate: "2026-07-31",
      });
    });

    it("is one day once the start has passed the end, times included", () => {
      const { onSave } = setup(busItem);
      setDay(screen.getByLabelText("Start date"), "2026-08-05");
      expect(endDay()).toHaveValue("2026-08-05");
      fireEvent.click(saveButton());
      const sent = onSave.mock.calls[0][1];
      expect(sent).toEqual({
        date: "2026-08-05",
        endDate: undefined,
        startTime: "22:30",
        endTime: "23:30",
      });
      // The key is what clears the column.
      expect("endDate" in sent).toBe(true);
    });

    it("keeps an end before the start when all-day goes off", () => {
      const { onSave } = setup({ ...busItem, isAllDay: true });
      fireEvent.click(screen.getByRole("switch", { name: "All-day" }));
      expect(screen.getByLabelText("End")).toHaveValue("07:10");
      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledWith("m1", { isAllDay: false });
    });

    // Its last day is not on the calendar, and all-day would put it there.
    it.each([
      ["several days", "2026-08-02", "2026-08-01"],
      ["the one evening", "2026-07-31", undefined],
    ])(
      "stays on %s as all-day goes on, for an end at 0:00",
      (_name, stored, shown) => {
        const { onSave } = setup({
          ...busItem,
          endTime: "00:00",
          endDate: stored,
        });
        const allDay = screen.getByRole("switch", { name: "All-day" });

        fireEvent.click(allDay);
        expect(endDay()).toHaveValue(shown ?? "2026-07-30");
        fireEvent.click(saveButton());
        const sent = onSave.mock.calls[0][1];
        expect(sent).toEqual({ isAllDay: true, endDate: shown });
        expect("endDate" in sent).toBe(true);

        // Back off within the same draft: nothing is left to save.
        fireEvent.click(allDay);
        expect(endDay()).toHaveValue(stored);
        expect(saveButton()).toBeDisabled();
      },
    );

    it("keeps an end date picked after all-day went on", () => {
      const { onSave } = setup({
        ...busItem,
        endTime: "00:00",
        endDate: "2026-08-02",
      });
      fireEvent.click(screen.getByRole("switch", { name: "All-day" }));
      setDay(endDay(), "2026-08-05");
      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledWith("m1", {
        isAllDay: true,
        endDate: "2026-08-05",
      });
    });

    it("offers none on an occurrence of a series", () => {
      renderPane(routineItem, { canEditDate: true });
      expect(screen.getByLabelText("Date")).toBeInTheDocument();
      expect(screen.queryByLabelText(/^End date/)).toBeNull();
    });
  });

  it("flips all-day inside the draft, hiding the times until saved", () => {
    const { onSave } = renderPane(manualItem, { canEditAllDay: true });
    const sw = screen.getByRole("switch", { name: "All-day" });
    expect(sw).toHaveAttribute("aria-checked", "false");
    fireEvent.click(sw);
    // The switch answers immediately even though nothing is written yet — the
    // draft is what the pane draws.
    expect(sw).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText("Start")).toBeNull();
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledWith("m1", { isAllDay: true });
  });

  it("hands back a usable span when all-day is turned OFF", () => {
    // A row created as all-day can carry no times at all, and a blank start
    // leaves it unrenderable on the time grid — so the draft fills the span in
    // rather than saving an all-day-less row with nothing to draw.
    const { onSave } = renderPane(
      { ...manualItem, isAllDay: true, startTime: "", endTime: "" },
      { canEditAllDay: true },
    );
    fireEvent.click(screen.getByRole("switch", { name: "All-day" }));
    expect(screen.getByLabelText("Start")).toHaveValue("09:00");
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledWith("m1", {
      isAllDay: false,
      startTime: "09:00",
      endTime: "10:00",
    });
  });

  it("keeps the other pending edits when all-day is flipped", () => {
    // The pane used to remount on the all-day flip (it was part of the key), so
    // under drafts that would have quietly eaten whatever else was typed.
    const { onSave } = renderPane(manualItem, { canEditAllDay: true });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist checkup" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "All-day" }));
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledWith("m1", {
      title: "Dentist checkup",
      isAllDay: true,
    });
  });
});

describe("EventEditorPane — series hint (#469 小粒)", () => {
  const hint = "Title and time edits ask about the series.";

  it("shows the hint on a routine occurrence when the host supplies it", () => {
    renderPane(routineItem, { labels: { ...LABELS, seriesHint: hint } });
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it("never shows it on a manual item, or when the label is omitted", () => {
    renderPane(manualItem, { labels: { ...LABELS, seriesHint: hint } });
    expect(screen.queryByText(hint)).toBeNull();
    renderPane(routineItem);
    expect(screen.queryByText(hint)).toBeNull();
  });
});

describe("EventEditorPane — tag slot (#468)", () => {
  const slot = <p>TAG SLOT</p>;

  it("renders the host's tag row on a manual event", () => {
    renderPane(manualItem, { tagSlot: slot });
    expect(screen.getByText("TAG SLOT")).toBeInTheDocument();
  });

  it("renders it on a routine occurrence too", () => {
    // The routine branch draws a different origin block, and the slot sits
    // right after it — a tag row that appeared only on one-off events would
    // leave repeats unfileable, which is the case the lens most needs.
    renderPane(routineItem, { tagSlot: slot });
    expect(screen.getByText("TAG SLOT")).toBeInTheDocument();
  });

  it("renders nothing extra when the host supplies no slot", () => {
    // The pane is pure presentation: the tag layer talks to a context, so a
    // host without one (or a surface that should not offer tagging) simply
    // omits the prop.
    renderPane(manualItem);
    expect(screen.queryByText("TAG SLOT")).toBeNull();
  });
});

/** #1374: the reminder field's copy, shaped as the host builds it. */
const REMINDER_BUNDLE = {
  label: "Reminder",
  options: [
    { value: null, label: "No reminder" },
    { value: 10, label: "10 min before" },
    { value: 30, label: "30 min before" },
  ],
};

describe("EventEditorPane — the reminder field (#1374)", () => {
  it("renders nothing when the host supplies no reminder bundle", () => {
    // The same "supplying the object renders the section" idiom the repeat
    // and convert bundles use — which is what kept every existing host and
    // every existing item literal compiling unchanged.
    renderPane(manualItem);
    expect(screen.queryByLabelText("Reminder")).toBeNull();
  });

  it("seeds the select from the item and rides the ONE save press (#628)", () => {
    const { onSave } = renderPane(
      { ...manualItem, reminderOffset: 10 },
      { reminder: true },
    );
    const select = screen.getByLabelText("Reminder") as HTMLSelectElement;
    expect(select.value).toBe("10");

    // Changed alongside a title edit: both must arrive in the SAME patch, or
    // a routine occurrence's scope dialog gets asked twice for one gesture.
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dentist v2" },
    });
    fireEvent.change(select, { target: { value: "30" } });
    fireEvent.click(saveButton());

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("m1", {
      title: "Dentist v2",
      reminderOffset: 30,
    });
  });

  it("sends null when the user picks 'no reminder'", () => {
    const { onSave } = renderPane(
      { ...manualItem, reminderOffset: 10 },
      { reminder: true },
    );
    fireEvent.change(screen.getByLabelText("Reminder"), {
      target: { value: "" },
    });
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledWith("m1", { reminderOffset: null });
  });

  it("sends nothing when the pick lands back on the stored value", () => {
    // Same rule every other field follows: the button must not light up for
    // a change it then declines to send.
    const { onSave } = renderPane(
      { ...manualItem, reminderOffset: 10 },
      { reminder: true },
    );
    fireEvent.change(screen.getByLabelText("Reminder"), {
      target: { value: "30" },
    });
    fireEvent.change(screen.getByLabelText("Reminder"), {
      target: { value: "10" },
    });
    expect(saveButton()).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("hides the field on an all-day row, which has no time to lead", () => {
    renderPane({ ...manualItem, isAllDay: true }, { reminder: true });
    expect(screen.queryByLabelText("Reminder")).toBeNull();
  });
});

/*
 * #1664 — the two-column layout.
 *
 * What is decidable here is the SPLIT, not the pixels (jsdom has no layout):
 * the same fields are present either way, they sit in two sibling columns when
 * the host asks for it, and the save footer stays outside both — it commits
 * the whole row, and inside a column it would read as that column's button.
 */
describe("EventEditorPane — two columns (#1664)", () => {
  const columns = (container: HTMLElement) =>
    container.querySelectorAll("[data-editor-column]");

  it("keeps one column by default", () => {
    const { container } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn() }}
        tagSlot={<p>TAG SLOT</p>}
      />,
    );
    expect(columns(container)).toHaveLength(0);
    screen.getByLabelText("Title");
    screen.getByText("TAG SLOT");
  });

  it("splits into two, with the same fields in them", () => {
    const { container } = render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn() }}
        tagSlot={<p>TAG SLOT</p>}
        twoColumn
      />,
    );
    const cols = columns(container);
    expect(cols).toHaveLength(2);
    // What the row IS on the left; what is attached to it on the right. The
    // name has no caption since #2936, so the field itself is looked up.
    expect(cols[0].contains(screen.getByLabelText("Title"))).toBe(true);
    expect(cols[1].textContent).toContain("TAG SLOT");
    expect(cols[1].textContent).toContain("Memo");
    // The footer commits the whole row, so it belongs to neither column.
    expect(cols[0].textContent).not.toContain("Save");
    expect(cols[1].textContent).not.toContain("Save");
    screen.getByRole("button", { name: "Save" });
  });
});

/*
 * #3166 — the phone's footer and its back button. On a 375px sheet the four
 * footer buttons wrapped one at a time, so Save could drop alone to the start
 * of the next line. jsdom has no layout, so what is pinned is the DOM the
 * wrap acts on: Cancel and Save are ONE item of the row.
 */
describe("EventEditorPane — the phone footer and the back button (#3166)", () => {
  const BACK = "Back";
  const backButton = () => screen.queryByRole("button", { name: BACK });

  it("keeps Cancel and Save in one cluster that does not fold on a phone", () => {
    render(
      <EventEditorPane
        item={manualItem}
        labels={LABELS}
        handlers={{ onSave: vi.fn(), onDelete: vi.fn() }}
        convert={{ label: CONVERT_LABEL, onConvert: vi.fn() }}
        cancel={{ label: "Cancel", onCancel: vi.fn() }}
      />,
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const commit = saveButton().parentElement as HTMLElement;
    expect(cancel.parentElement).toBe(commit);
    // Delete and the convert stay outside, so only they move apart on a wrap.
    expect(commit.contains(screen.getByRole("button", { name: "Delete" }))).toBe(
      false,
    );
    expect(commit.contains(convertButton())).toBe(false);
    expect(commit).toHaveClass(
      "ml-auto",
      "max-md:shrink-0",
      "max-md:whitespace-nowrap",
      "max-md:gap-2",
    );
    // The one control height, 0.75rem in from each side — on a phone only.
    for (const button of [cancel, saveButton()]) {
      expect(button).toHaveClass(
        ...CARD_BTN_TAP.split(" "),
        "max-md:px-3",
        "px-4",
      );
    }
  });

  it("keeps Save in the cluster when the host passes no Cancel", () => {
    renderPane(manualItem);
    expect(saveButton().parentElement).toHaveAttribute(
      "data-detail-footer-commit",
    );
  });

  /** The host's guarded close, as ScheduleOverlayHost wires it (#628). */
  function Host({
    wide,
    confirm,
    backLabel = BACK,
  }: {
    wide: boolean;
    confirm: () => boolean;
    backLabel?: string;
  }) {
    const dirtyRef = useRef(false);
    const [open, setOpen] = useState(true);
    const close = () => {
      if (dirtyRef.current && !confirm()) return;
      dirtyRef.current = false;
      setOpen(false);
    };
    return (
      <ResponsiveDetailFrame
        wide={wide}
        open={open}
        title="Event details"
        closeLabel="Close"
        onClose={close}
      >
        <EventEditorPane
          item={manualItem}
          labels={{ ...LABELS, heading: "Edit event" }}
          handlers={{
            onSave: vi.fn(),
            onDirtyChange: (dirty) => {
              dirtyRef.current = dirty;
            },
          }}
          cancel={{ label: "Cancel", onCancel: close, backLabel }}
        />
      </ResponsiveDetailFrame>
    );
  }

  it("puts a back button left of the band on the phone's sheet", () => {
    render(<Host wide={false} confirm={() => true} />);
    const back = backButton()!;
    const band = screen.getByRole("heading", { name: "Edit event" });
    expect(back.nextElementSibling).toBe(band);
    expect(back.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    // The sheet still opens on the item's name, not on the back button.
    expect(back).toHaveAttribute("data-dialog-autofocus", "skip");
    // The band still names the dialog on its own.
    screen.getByRole("dialog", { name: "Edit event" });
  });

  it("closes on back when nothing is pending, without asking", () => {
    const confirm = vi.fn(() => true);
    render(<Host wide={false} confirm={confirm} />);
    fireEvent.click(backButton()!);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before discarding a pending draft, and stays on a no", () => {
    const confirm = vi.fn(() => false);
    render(<Host wide={false} confirm={confirm} />);
    fireEvent.change(screen.getByDisplayValue("Dentist"), {
      target: { value: "Dentist (moved)" },
    });
    fireEvent.click(backButton()!);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Dentist (moved)")).toBeInTheDocument();
  });

  it("closes once the discard is agreed", () => {
    const confirm = vi.fn(() => true);
    render(<Host wide={false} confirm={confirm} />);
    fireEvent.change(screen.getByDisplayValue("Dentist"), {
      target: { value: "Dentist (moved)" },
    });
    fireEvent.click(backButton()!);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("draws no back button on the Desktop overlay", () => {
    render(<Host wide confirm={() => true} />);
    screen.getByRole("heading", { name: "Edit event" });
    expect(backButton()).toBeNull();
  });

  it("draws no back button when the host names none", () => {
    render(<Host wide={false} confirm={() => true} backLabel="" />);
    expect(backButton()).toBeNull();
  });

  it("draws no back button outside a frame", () => {
    render(
      <EventEditorPane
        item={manualItem}
        labels={{ ...LABELS, heading: "Edit event" }}
        handlers={{ onSave: vi.fn() }}
        cancel={{ label: "Cancel", onCancel: vi.fn(), backLabel: BACK }}
      />,
    );
    expect(backButton()).toBeNull();
  });
});

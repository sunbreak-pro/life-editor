import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EmptyState } from "@life-editor/shared";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";

/*
 * #2793 — the Notes tab and its "+ ノート" create pill were both announced as
 * "ノート". The pill left the main column in #2926; the entry that still
 * pairs the short visible text with the spoken action is the list's empty-
 * state CTA (`materials.notes.addCta` shown, `materials.notes.addAria` spoken,
 * pinned against the keys in notesView.test.tsx). This file pins the real
 * catalog strings, which that suite cannot see because it stubs `t` to return
 * the key.
 */

describe("note create button's accessible name (#2793)", () => {
  it.each([
    ["ja", ja, "ノートを作成", "ノート"],
    ["en", en, "Create note", "Note"],
  ])(
    "reads %s as the action while the visible text stays short",
    (_l, cat, name, visible) => {
      const notes = cat.materials.notes;
      expect(notes.addAria).toBe(name);
      expect(notes.addCta).toBe(visible);

      render(
        <EmptyState
          message={notes.empty}
          cta={{
            label: notes.addCta,
            ariaLabel: notes.addAria,
            onClick: () => {},
          }}
        />,
      );
      const cta = screen.getByRole("button", { name });
      expect(cta.textContent).toBe(visible);
      // The tab is named by the bare label; the button must not answer to it.
      expect(screen.queryByRole("button", { name: visible })).toBeNull();
    },
  );
});

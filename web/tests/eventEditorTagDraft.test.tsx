import { describe, it, expect, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  ToastProvider,
  WikiTagsUnifiedContext,
  WikiTagsUnifiedProvider,
  type DataService,
  type WikiTagsUnifiedContextValue,
  type WikiTagAssignmentUnified as WikiTagAssignment,
} from "@life-editor/shared";
import { stubDataService, createBumpableSync } from "./helpers";
import {
  ScheduleEventEditor,
  type ScheduleEventEditorProps,
} from "../src/schedule/ScheduleEventEditor";
import { useEventTagDraft } from "../src/schedule/useEventTagDraft";

/*
 * #2447 — 「キャンセル」 on the event editor kept the tag changes.
 *
 * The tag picker wrote each pick on the spot while every other field waited
 * for 「保存」, so cancelling (and answering 「破棄」) took the title back and
 * left the tag on the event. The picks are staged now, like the create panel's
 * tag field (#2220): nothing reaches the DataService until the save press, and
 * a panel that closes without one leaves the event's tags as they were.
 *
 * The real picker under the real Provider: the Schedule suites stub the picker,
 * so they cannot see where its writes go.
 */

const { wrapper: SyncWrapper } = createBumpableSync();

const WORK = { id: "tag-work", name: "Work", color: "#1e3a8a", icon: null };
const HOME = { id: "tag-home", name: "Home", color: null, icon: null };

function assignment(
  id: string,
  tagId: string,
  itemId = "event-1",
  createdAt = "2026-11-01T00:00:00.000Z",
): WikiTagAssignment {
  return {
    id,
    itemId,
    tagId,
    createdAt,
    updatedAt: createdAt,
    isDisplayColor: false,
    isDeleted: false,
  } as WikiTagAssignment;
}

function setup(
  existing: WikiTagAssignment[] = [],
  over: {
    routineId?: string;
    onOpenTag?: ScheduleEventEditorProps["onOpenTag"];
  } = {},
) {
  const assignTagToItem = vi.fn(
    async (id: string, itemId: string, tagId: string) =>
      ({
        ...assignment(id, tagId, itemId, new Date().toISOString()),
      }) as WikiTagAssignment,
  );
  const unassignTagFromItem = vi.fn(async () => undefined);
  const setDisplayColorTag = vi.fn(async () => undefined);
  const ds = stubDataService({
    listAllWikiTagsUnified: async () => [{ ...WORK }, { ...HOME }],
    listAllTagConnections: async () => [],
    listAllTagAssignments: async () => existing,
    assignTagToItem,
    unassignTagFromItem,
    setDisplayColorTag,
  }) as DataService;
  const onDirtyChange = vi.fn();
  const props: ScheduleEventEditorProps = {
    item: {
      id: "event-1",
      title: "打ち合わせ",
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "11:00",
      isAllDay: false,
      memo: "",
      isRoutine: over.routineId != null,
    },
    isWide: true,
    routineId: over.routineId ?? null,
    onOpenTag: over.onOpenTag,
    handlers: { onSave: vi.fn(), onDirtyChange },
    options: { canEditDate: true, canEditAllDay: true },
    repeat: {
      value: null,
      weekdayLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      labels: {
        frequency: "frequency",
        frequencyDaily: "frequencyDaily",
        frequencyWeekdays: "frequencyWeekdays",
        frequencyInterval: "frequencyInterval",
        intervalEvery: "intervalEvery",
        intervalDays: "intervalDays",
        startDate: "startDate",
      },
      onChange: vi.fn(),
    },
    onConvertToTodo: vi.fn(),
  };
  const utils = render(
    <SyncWrapper>
      <ToastProvider>
        <WikiTagsUnifiedProvider dataService={ds}>
          <ScheduleEventEditor {...props} />
        </WikiTagsUnifiedProvider>
      </ToastProvider>
    </SyncWrapper>,
  );
  return {
    ...utils,
    assignTagToItem,
    unassignTagFromItem,
    setDisplayColorTag,
    onDirtyChange,
  };
}

async function pick(name: string) {
  const trigger = await screen.findByRole("button", { name: "Add tag" });
  await act(async () => {
    fireEvent.click(trigger);
  });
  const row = (await screen.findByText(name)).closest("button");
  if (!row) throw new Error(`no candidate row for ${name}`);
  await act(async () => {
    fireEvent.click(row);
  });
}

const saveButton = () =>
  screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("event editor tags wait for Save (#2447)", () => {
  it("shows a picked tag without writing it, and marks the draft unsaved", async () => {
    const { assignTagToItem, onDirtyChange } = setup();
    await pick("Work");

    expect(screen.getByRole("button", { name: "Remove tag Work" })).toBeTruthy();
    expect(assignTagToItem).not.toHaveBeenCalled();
    // The host's discard question reads this flag, so Cancel asks first.
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    // A tag-only change is something Save can commit.
    expect(saveButton().disabled).toBe(false);
  });

  it("writes nothing when the panel closes without a save", async () => {
    const { assignTagToItem, unmount } = setup();
    await pick("Work");

    // What the discard answer does: the frame takes the panel down.
    unmount();
    expect(assignTagToItem).not.toHaveBeenCalled();
  });

  it("writes the picked tag from the save press", async () => {
    const { assignTagToItem, onDirtyChange } = setup();
    await pick("Work");

    await act(async () => {
      fireEvent.click(saveButton());
    });

    await waitFor(() =>
      expect(assignTagToItem).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        "event-1",
        "tag-work",
      ),
    );
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(screen.getByRole("button", { name: "Remove tag Work" })).toBeTruthy();
  });

  it("stages a removal too, and sends it on save", async () => {
    const { unassignTagFromItem } = setup([assignment("assign-1", "tag-work")]);
    const remove = await screen.findByRole("button", { name: "Remove tag Work" });

    await act(async () => {
      fireEvent.click(remove);
    });
    expect(screen.queryByRole("button", { name: "Remove tag Work" })).toBeNull();
    expect(unassignTagFromItem).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(saveButton());
    });
    await waitFor(() =>
      expect(unassignTagFromItem).toHaveBeenCalledExactlyOnceWith("assign-1"),
    );
  });

  it("is not dirty when a pick is taken back before saving", async () => {
    const { onDirtyChange } = setup();
    await pick("Work");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove tag Work" }));
    });

    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(saveButton().disabled).toBe(true);
  });
});

/*
 * #3013 — the chips pick the event's colour, and the pick is part of the same
 * draft: written on 「保存」, after the tags, and thrown away with a cancel.
 */
describe("event editor colour choice waits for Save (#3013)", () => {
  // Work went on first, so it colours the event until someone picks.
  const TWO = [
    assignment("assign-work", "tag-work", "event-1", "2026-10-01T00:00:00.000Z"),
    assignment("assign-home", "tag-home", "event-1", "2026-11-01T00:00:00.000Z"),
  ];
  const radio = (name: string) =>
    screen.getByRole("radio", { name: `Use "${name}" for this item's calendar colour` });
  const checked = (name: string) => radio(name).getAttribute("aria-checked");

  it("draws the chips as one radio group with the live pick checked", async () => {
    setup(TWO);
    const group = await screen.findByRole("radiogroup", {
      name: "Colour the calendar by",
    });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(2);
    expect(checked("Work")).toBe("true");
    expect(checked("Home")).toBe("false");
  });

  it("holds a pick until Save, then writes it once", async () => {
    const { setDisplayColorTag, onDirtyChange } = setup(TWO);
    await screen.findByRole("radiogroup");
    await act(async () => {
      fireEvent.click(radio("Home"));
    });
    expect(checked("Home")).toBe("true");
    expect(checked("Work")).toBe("false");
    expect(setDisplayColorTag).not.toHaveBeenCalled();
    // A colour-only change is unsaved, and Save can commit it.
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(saveButton().disabled).toBe(false);

    await act(async () => {
      fireEvent.click(saveButton());
    });
    await waitFor(() =>
      expect(setDisplayColorTag).toHaveBeenCalledExactlyOnceWith(
        "event-1",
        "assign-home",
      ),
    );
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("writes nothing when the panel closes without a save", async () => {
    const { setDisplayColorTag, unmount } = setup(TWO);
    await screen.findByRole("radiogroup");
    await act(async () => {
      fireEvent.click(radio("Home"));
    });
    unmount();
    expect(setDisplayColorTag).not.toHaveBeenCalled();
  });

  it("is not dirty when the pick goes back to the live one", async () => {
    const { onDirtyChange } = setup(TWO);
    await screen.findByRole("radiogroup");
    await act(async () => {
      fireEvent.click(radio("Home"));
    });
    await act(async () => {
      fireEvent.click(radio("Work"));
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(saveButton().disabled).toBe(true);
  });

  it("lets a tag picked in the same draft be the colour, written after it lands", async () => {
    const { assignTagToItem, setDisplayColorTag } = setup([TWO[0]]);
    await pick("Home");
    // Two chips now, so the choice appears, before anything is saved.
    await act(async () => {
      fireEvent.click(radio("Home"));
    });
    expect(assignTagToItem).not.toHaveBeenCalled();
    expect(setDisplayColorTag).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(saveButton());
    });
    await waitFor(() => expect(setDisplayColorTag).toHaveBeenCalledTimes(1));
    expect(assignTagToItem).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      "event-1",
      "tag-home",
    );
    const newId = assignTagToItem.mock.calls[0][0];
    expect(setDisplayColorTag).toHaveBeenCalledWith("event-1", newId);
    // The tag goes on first, then the colour.
    expect(assignTagToItem.mock.invocationCallOrder[0]).toBeLessThan(
      setDisplayColorTag.mock.invocationCallOrder[0],
    );
  });

  it("shows one tag's colour square and no radio, and no colour at all without tags", async () => {
    const one = setup([TWO[0]]);
    await screen.findByRole("button", { name: "Remove tag Work" });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(one.container.querySelector("[data-tag-swatch]")).not.toBeNull();
    one.unmount();

    const none = setup([]);
    await screen.findByRole("button", { name: "Add tag" });
    expect(none.container.querySelector("[data-tag-swatch]")).toBeNull();
    expect(none.container.textContent ?? "").not.toMatch(/colour/i);
  });
});

/*
 * #3013 — 「タグの色を変える」 as an icon button that opens the tag colouring
 * the event, as the draft has it.
 */
describe("event editor 「タグの色を変える」 (#3013)", () => {
  const TWO = [
    assignment("assign-work", "tag-work", "event-1", "2026-10-01T00:00:00.000Z"),
    assignment("assign-home", "tag-home", "event-1", "2026-11-01T00:00:00.000Z"),
  ];
  const LABEL = "Change the tag's colour";

  it("is an icon button with a name, opening the tag that colours the event", async () => {
    const onOpenTag = vi.fn();
    setup(TWO, { onOpenTag });
    const button = await screen.findByRole("button", { name: LABEL });
    expect(button.textContent).toBe("");
    expect(button.getAttribute("title")).toBe(LABEL);
    fireEvent.click(button);
    expect(onOpenTag).toHaveBeenCalledWith("tag-work");

    // Follows the draft's pick.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("radio", {
          name: 'Use "Home" for this item\'s calendar colour',
        }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: LABEL }));
    expect(onOpenTag).toHaveBeenLastCalledWith("tag-home");
  });

  it("sits in the tag row, after the tags", async () => {
    const { container } = setup(TWO, { onOpenTag: vi.fn() });
    const button = await screen.findByRole("button", { name: LABEL });
    const row = container.querySelector("[data-event-tag-row]");
    expect(button.parentElement).toBe(row);
    const picker = row?.querySelector("[data-event-tag-picker]");
    expect(picker?.nextElementSibling).toBe(button);
  });

  it("is not drawn without tags, or without onOpenTag", async () => {
    const none = setup([], { onOpenTag: vi.fn() });
    await screen.findByRole("button", { name: "Add tag" });
    expect(screen.queryByRole("button", { name: LABEL })).toBeNull();
    none.unmount();

    setup(TWO);
    await screen.findByRole("radiogroup");
    expect(screen.queryByRole("button", { name: LABEL })).toBeNull();
  });
});

/*
 * #3013 — with 「この回のみ」 gone, a repeat's tags always go on its series.
 */
describe("a repeat's tags go on the series (#3013)", () => {
  it("writes a picked tag against the routine id on save", async () => {
    const { assignTagToItem } = setup([], { routineId: "routine-1" });
    expect(screen.queryByText("Every occurrence")).toBeNull();
    expect(screen.queryByText("This one only")).toBeNull();
    expect(screen.queryByText("Skip this day")).toBeNull();
    await pick("Work");
    await act(async () => {
      fireEvent.click(saveButton());
    });
    await waitFor(() =>
      expect(assignTagToItem).toHaveBeenCalledExactlyOnceWith(
        expect.any(String),
        "routine-1",
        "tag-work",
      ),
    );
  });
});

/*
 * #2924 — a series' repeat change runs this save, then splits the series and
 * copies its tags onto the rows it cuts loose. The split waits on what save()
 * returns, so that has to settle only once the writes have.
 */
describe("the tag save resolves when its writes are done (#2924)", () => {
  function draft(assign: (itemId: string, tagId: string) => Promise<void>) {
    const ds = stubDataService({
      listAllWikiTagsUnified: async () => [{ ...WORK }, { ...HOME }],
      listAllTagConnections: async () => [],
      listAllTagAssignments: async () => [],
      assignTagToItem: vi.fn(async (id: string, itemId: string, tagId: string) => {
        await assign(itemId, tagId);
        return { ...assignment(id, tagId), itemId } as WikiTagAssignment;
      }),
    }) as DataService;
    const onWriteFailed = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={ds}>{children}</WikiTagsUnifiedProvider>
      </SyncWrapper>
    );
    const hook = renderHook(() => useEventTagDraft(onWriteFailed), { wrapper });
    return { hook, onWriteFailed };
  }

  it("settles only after the staged writes have landed", async () => {
    let finish: () => void = () => {};
    const { hook } = draft(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    act(() => hook.result.current.stagedFor("event-1")?.onChange(["tag-work"]));
    await waitFor(() => expect(hook.result.current.dirty).toBe(true));

    let settled = false;
    let saving: Promise<void> = Promise.resolve();
    act(() => {
      saving = hook.result.current.save().then(() => {
        settled = true;
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(settled).toBe(false);
    await act(async () => {
      finish();
      await saving;
    });
    expect(settled).toBe(true);
  });

  it("resolves rather than rejects when a write fails, having said so itself", async () => {
    const { hook, onWriteFailed } = draft(async () => {
      throw new Error("offline");
    });
    act(() => hook.result.current.stagedFor("event-1")?.onChange(["tag-work"]));
    await waitFor(() => expect(hook.result.current.dirty).toBe(true));
    await act(async () => {
      await hook.result.current.save();
    });
    expect(onWriteFailed).toHaveBeenCalledTimes(1);
  });
});

/*
 * #3013 — a colour picked on a tag the same save puts on. The context's
 * `setDisplayColorTag` finds the assignment in the cache of the render it came
 * from, so the save has to wait for a render that holds the new tag. Run
 * outside act(), as a browser does: act() would flush that render at once and
 * hide a save that does not wait.
 */
describe("the colour of a just-added tag waits for its render (#3013)", () => {
  it("writes the pick against the new assignment, once", async () => {
    const assigned: WikiTagAssignment[] = [];
    const setDisplayColorTag = vi.fn(async () => undefined);
    const ds = stubDataService({
      listAllWikiTagsUnified: async () => [{ ...WORK }, { ...HOME }],
      listAllTagConnections: async () => [],
      listAllTagAssignments: async () => [],
      assignTagToItem: vi.fn(async (id: string, itemId: string, tagId: string) => {
        const row = assignment(id, tagId, itemId);
        assigned.push(row);
        return row;
      }),
      setDisplayColorTag,
    }) as DataService;
    const onWriteFailed = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={ds}>{children}</WikiTagsUnifiedProvider>
      </SyncWrapper>
    );
    const hook = renderHook(() => useEventTagDraft(onWriteFailed), { wrapper });
    await waitFor(() => expect(hook.result.current.stagedFor("event-1")).toBeDefined());
    act(() =>
      hook.result.current.stagedFor("event-1")?.onChange(["tag-work", "tag-home"]),
    );
    act(() => hook.result.current.stagedFor("event-1")?.onColorChange("tag-home"));
    expect(hook.result.current.colorTagFor("event-1")).toBe("tag-home");

    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      await hook.result.current.save();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = before;
    }

    expect(onWriteFailed).not.toHaveBeenCalled();
    const home = assigned.find((a) => a.tagId === "tag-home");
    expect(setDisplayColorTag).toHaveBeenCalledExactlyOnceWith("event-1", home?.id);
  });

  /*
   * A context whose value never changes stands in for a render that never
   * comes: without the time cap, save() would wait on it forever and the Save
   * button with it.
   */
  it("stops waiting after its time cap, and the save still resolves", async () => {
    vi.useFakeTimers();
    try {
      const assignTagToItem = vi.fn(async () => assignment("a-new", "tag-home"));
      const setDisplayColorTag = vi.fn(async () => {
        // What the real context does when its cache lacks the assignment.
        throw new Error("tag-home is not assigned to event-1");
      });
      const value = {
        getTagsForItem: () => [],
        assignTagToItem,
        unassignTagFromItem: vi.fn(async () => undefined),
        setDisplayColorTag,
      } as unknown as WikiTagsUnifiedContextValue;
      const onWriteFailed = vi.fn();
      const wrapper = ({ children }: { children: ReactNode }) => (
        <WikiTagsUnifiedContext.Provider value={value}>
          {children}
        </WikiTagsUnifiedContext.Provider>
      );
      const hook = renderHook(() => useEventTagDraft(onWriteFailed), { wrapper });
      act(() => hook.result.current.stagedFor("event-1")?.onChange(["tag-home"]));
      act(() => hook.result.current.stagedFor("event-1")?.onColorChange("tag-home"));

      let settled = false;
      act(() => {
        void hook.result.current.save().then(() => {
          settled = true;
        });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(999);
      });
      expect(assignTagToItem).toHaveBeenCalledTimes(1);
      expect(setDisplayColorTag).not.toHaveBeenCalled();
      expect(settled).toBe(false);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(settled).toBe(true);
      // Written from what was known, and the missing tag reported.
      expect(setDisplayColorTag).toHaveBeenCalledExactlyOnceWith(
        "event-1",
        "tag-home",
      );
      expect(onWriteFailed).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops the cap's timer when the editor unmounts mid-wait", async () => {
    vi.useFakeTimers();
    try {
      const value = {
        getTagsForItem: () => [],
        assignTagToItem: vi.fn(async () => assignment("a-new", "tag-home")),
        unassignTagFromItem: vi.fn(async () => undefined),
        setDisplayColorTag: vi.fn(async () => undefined),
      } as unknown as WikiTagsUnifiedContextValue;
      const wrapper = ({ children }: { children: ReactNode }) => (
        <WikiTagsUnifiedContext.Provider value={value}>
          {children}
        </WikiTagsUnifiedContext.Provider>
      );
      const hook = renderHook(() => useEventTagDraft(vi.fn()), { wrapper });
      act(() => hook.result.current.stagedFor("event-1")?.onChange(["tag-home"]));
      act(() => hook.result.current.stagedFor("event-1")?.onColorChange("tag-home"));
      let saving: Promise<void> = Promise.resolve();
      act(() => {
        saving = hook.result.current.save();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(vi.getTimerCount()).toBe(1);

      hook.unmount();
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => {
        await saving;
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

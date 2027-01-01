import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  AttachmentCleanupPanel,
  AuthCard,
  ColorPicker,
  ItemActionPopover,
  ItemLinkPreviewCard,
  PasswordResetRequestCard,
  PasswordUpdateForm,
  SegmentedToggle,
  SettingsAccount,
  SettingsDayStart,
  SettingsGeneral,
  SettingsLanguage,
  SettingsProfile,
  SettingsReset,
  SettingsSchedule,
  SettingsTabsNav,
  TagHubView,
  TodoAddDialog,
  TodoStatusChoices,
  TrashView,
  buildTagHubModel,
  type SettingsAccountLabels,
  type TrashGroup,
  type TrashViewLabels,
} from "../src/components";
import {
  CARD_BTN_TAP,
  ICON_TAP_NARROW,
  WRAP_BTN_TAP,
} from "../src/components/styleTokens";
import {
  TAG_HUB_LABELS,
  formatCount,
  formatUnusedTags,
} from "./tagHubLabels";

/*
 * The phone's control heights on the SETTINGS lane (#1562, #3215).
 *
 * jsdom has no layout (CLAUDE.md §7.1), so nothing here can measure a height:
 * every assertion pins the CLASS CONTRACT that produces the size, which is
 * what the rest of the repo's sizing guards do (sharedTapTargets.test.tsx says
 * so in as many words).
 *
 * Two halves to every case, and the second is the point:
 *   - a phone takes the one height of its one-line controls, and
 *   - the DESKTOP size did not move (`h-9` / `h-7` still painted).
 * The constants are `max-md:`, and 768px is exactly WIDE_BREAKPOINT_PX, so they
 * and the components' own `wide` flag flip on the same pixel.
 */

function mockMatchMedia(matches: boolean) {
  // @ts-expect-error — minimal stub, only `matches` is read.
  window.matchMedia = () => ({
    matches,
    media: "",
    addEventListener: () => {},
    removeEventListener: () => {},
  });
}

afterEach(() => {
  // @ts-expect-error — removing the stub restores the wide fallback.
  delete window.matchMedia;
});

/**
 * Both halves of the contract in one place. The old floors must be gone too:
 * `cn` is a plain join, so one left behind would be settled by emit order.
 */
function expectPhoneHeight(
  el: HTMLElement,
  constant: string,
  desktopHeight: string,
) {
  expect(el).toHaveClass(...constant.split(" "), desktopHeight);
  expect(el).not.toHaveClass("max-md:min-h-11");
  expect(el.className).not.toContain("max-md:min-h-lumen-tap-touch");
}

describe("#1562 — the settings category list", () => {
  it("keeps the rows at the phone's row height, and at 36px on Desktop", () => {
    render(
      <SettingsTabsNav
        tabs={[
          { id: "general", label: "General", icon: null },
          { id: "tips", label: "Tips", icon: null },
        ]}
        value="general"
        onSelect={() => {}}
        label="Settings categories"
      />,
    );

    for (const name of ["General", "Tips"]) {
      // Rows of a list, which #3215 leaves out. NavItem also draws the Desktop
      // sidebar, where 36px is the density the rail was designed at — hence
      // the conditional floor.
      const row = screen.getByRole("button", { name });
      expect(row).toHaveClass("max-md:min-h-11", "h-9");
      expect(row).not.toHaveClass("min-h-11");
    }
  });
});

describe("#1562 — the general cards", () => {
  const ACCOUNT_LABELS: SettingsAccountLabels = {
    heading: "Account",
    description: "Your sign-in details.",
    emailLabel: "Signed in as",
    signOutHeading: "Sign out",
    signOutDescription: "End this session.",
    signOutButton: "Sign out",
    newPassword: "New password",
    newPasswordHelper: "At least 8 characters.",
    confirmPassword: "Confirm password",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submit: "Change password",
    busy: "Saving…",
  };

  function renderAccount() {
    return render(
      <SettingsAccount
        email="a@example.com"
        password=""
        onPasswordChange={() => {}}
        confirmPassword=""
        onConfirmPasswordChange={() => {}}
        error={null}
        notice={null}
        busy={false}
        onSubmit={() => {}}
        onSignOut={() => {}}
        labels={ACCOUNT_LABELS}
      />,
    );
  }

  it("sizes sign-out and the password submit", () => {
    renderAccount();

    for (const name of ["Sign out", "Change password"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        WRAP_BTN_TAP,
        "h-9",
      );
    }
  });

  // #2753: self-service deletion was a distribution feature. The card keeps
  // only the password change and the sign-out.
  it("offers no way to delete the account", () => {
    renderAccount();

    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    expect(screen.queryByText(/delete/i)).toBeNull();
  });

  it("keeps the full-width auth submit wide, at the same phone height", () => {
    render(
      <PasswordUpdateForm
        password=""
        onPasswordChange={() => {}}
        confirmPassword=""
        onConfirmPasswordChange={() => {}}
        error={null}
        busy={false}
        onSubmit={() => {}}
        labels={ACCOUNT_LABELS}
        fullWidthSubmit
      />,
    );

    const submit = screen.getByRole("button", { name: "Change password" });
    expect(submit).toHaveClass("w-full");
    expectPhoneHeight(submit, WRAP_BTN_TAP, "h-11");
  });

  it("sizes the reset button", () => {
    render(
      <SettingsReset
        onReset={() => {}}
        labels={{
          heading: "Reset",
          description: "Back to defaults.",
          button: "Reset preferences",
        }}
      />,
    );

    expectPhoneHeight(
      screen.getByRole("button", { name: "Reset preferences" }),
      WRAP_BTN_TAP,
      "h-9",
    );
  });
});

describe("#1562 — the trash controls", () => {
  const LABELS: TrashViewLabels = {
    empty: "Trash is empty",
    emptyDescription: "Deleted items will appear here.",
    restore: "Restore",
    restoring: "Restoring…",
    deleting: "Deleting…",
    deletePermanently: "Delete permanently",
    confirmMessage: 'Permanently delete "{name}"?',
    cascadeWarning: "Sub-items go too.",
    cancel: "Cancel",
    close: "Close",
    selectItem: 'Select "{name}"',
    selectGroup: "Select all {name}",
    selectedCount: "{count} selected",
    clearSelection: "Clear the selection",
    restoreSelected: "Restore selected",
    deleteSelected: "Delete selected",
    emptyTrash: "Empty the trash",
    confirmSelectionMessage: "{count} items will be deleted.",
    confirmEmptyMessage: "All {count} items will be deleted.",
    restoringMany: "Restoring…",
    deletingMany: "Deleting…",
  };

  const GROUPS: TrashGroup[] = [
    { category: "todos", title: "Todos", items: [{ id: "t1", label: "Milk" }] },
  ];

  function renderTrash() {
    return render(
      <TrashView
        groups={GROUPS}
        onRestore={vi.fn()}
        onPermanentDelete={vi.fn()}
        onRestoreMany={vi.fn()}
        onPermanentDeleteMany={vi.fn()}
        labels={LABELS}
      />,
    );
  }

  it("sizes the empty-trash and per-row restore buttons", () => {
    renderTrash();

    for (const name of ["Empty the trash", "Restore"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        WRAP_BTN_TAP,
        "h-7",
      );
    }
  });

  it("sizes the bulk actions once something is selected", () => {
    renderTrash();
    fireEvent.click(screen.getByRole("checkbox", { name: 'Select "Milk"' }));

    for (const name of ["Restore selected", "Delete selected"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        WRAP_BTN_TAP,
        "h-7",
      );
    }
  });

  it("gives the group checkbox the same box the row checkboxes already had", () => {
    // It was pinned `wide`, so it stayed a 24px box on a phone while the row
    // checkboxes beside it were larger — the same control, two different sizes.
    mockMatchMedia(false);
    renderTrash();

    const group = screen
      .getByRole("checkbox", { name: "Select all Todos" })
      .closest("label");
    expect(group).toHaveClass(...ICON_TAP_NARROW.split(" "));
    expect(group).not.toHaveClass("h-6");
  });

  it("keeps the group checkbox at its mouse size on Desktop", () => {
    mockMatchMedia(true);
    renderTrash();

    const group = screen
      .getByRole("checkbox", { name: "Select all Todos" })
      .closest("label");
    expect(group).toHaveClass("h-6", "w-6");
    expect(group).not.toHaveClass(...ICON_TAP_NARROW.split(" "));
  });
});

describe("#1562 — the tag editor, now inside the Connect hub (#1643)", () => {
  const MODEL = buildTagHubModel({
    tags: [
      {
        id: "tag-1",
        name: "work",
        color: null,
        icon: null,
        createdAt: "2026-08-01T00:00:00Z",
        updatedAt: "2026-08-01T00:00:00Z",
        isDeleted: false,
        deletedAt: null,
      },
    ],
    assignments: [
      {
        id: "a1",
        itemId: "task-1",
        tagId: "tag-1",
        createdAt: "2026-08-01T00:00:00Z",
        isDisplayColor: false,
        updatedAt: "2026-08-01T00:00:00Z",
        isDeleted: false,
        deletedAt: null,
      },
    ],
    items: [{ id: "task-1", role: "task", title: "Buy milk" }],
    untaggedName: "Untagged",
  });

  function renderHub(over: Partial<React.ComponentProps<typeof TagHubView>> = {}) {
    return render(
      <TagHubView
        model={MODEL}
        selectedTagId="tag-1"
        onSelectTag={vi.fn()}
        query=""
        onQueryChange={vi.fn()}
        onOpenItem={vi.fn()}
        formatCount={formatCount}
        formatUnusedTags={formatUnusedTags}
        wide
        isLoading={false}
        labels={TAG_HUB_LABELS}
        editOpen
        onToggleEdit={vi.fn()}
        onEditTag={vi.fn()}
        onEditChange={vi.fn()}
        onEditSave={vi.fn()}
        onDeleteTag={vi.fn()}
        onCreateTag={vi.fn()}
        {...over}
      />,
    );
  }

  it("sizes the rail's add button", () => {
    renderHub();
    expectPhoneHeight(
      screen.getByRole("button", { name: TAG_HUB_LABELS.addButton }),
      CARD_BTN_TAP,
      "h-7",
    );
  });

  it("sizes save, delete and the two ends of the colour row in the edit block", () => {
    renderHub();

    expectPhoneHeight(
      screen.getByRole("button", { name: TAG_HUB_LABELS.edit.save }),
      WRAP_BTN_TAP,
      "h-7",
    );
    for (const control of [
      screen.getByRole("button", { name: TAG_HUB_LABELS.deleteTag }),
      screen.getByRole("button", { name: TAG_HUB_LABELS.edit.colorNone }),
      screen.getByLabelText(TAG_HUB_LABELS.edit.colorOther).closest("label"),
    ]) {
      expect(control).toHaveClass(...CARD_BTN_TAP.split(" "));
      expect(control).not.toHaveClass("max-md:min-h-11");
    }
  });

  it("sizes the icon strip's glyphs and the Show more button (#2389)", () => {
    renderHub();
    const strip = screen.getByRole("group", {
      name: TAG_HUB_LABELS.edit.iconLabel,
    });
    for (const cell of strip.children) {
      expect(cell).toHaveClass("h-8", "w-8", ...ICON_TAP_NARROW.split(" "));
    }
    expect(
      screen.getByRole("button", { name: TAG_HUB_LABELS.edit.iconMore }),
    ).toHaveClass(...CARD_BTN_TAP.split(" "));
  });

  it("makes the row menu a square on narrow — it is icon-only", () => {
    renderHub({ wide: false, selectedTagId: null });
    const menu = screen.getByRole("button", {
      name: `work: ${TAG_HUB_LABELS.rowMenu}`,
    });
    expect(menu).toHaveClass(...ICON_TAP_NARROW.split(" "));
  });

  it("sizes the narrow-only back link", () => {
    mockMatchMedia(false);
    renderHub({ wide: false });

    expect(screen.getByRole("button", { name: TAG_HUB_LABELS.back })).toHaveClass(
      ...ICON_TAP_NARROW.split(" "),
    );
  });

  it("leaves a ColorPicker that asked for nothing unchanged", () => {
    render(
      <ColorPicker
        label="Color"
        clearLabel="No color"
        customLabel="Custom"
        onPick={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Color" })).not.toHaveClass(
      ...CARD_BTN_TAP.split(" "),
    );
  });
});

describe("#2517 — the Schedule, Profile and attachment-cleanup cards", () => {
  const SCHEDULE_LABELS = {
    heading: "Schedule",
    description: "How the calendar opens.",
    initialViewLabel: "Opens on",
    week: "Week",
    month: "Month",
    hint: "Desktop only.",
    reminderLabel: "Reminders",
    reminderDescription: "Notify before an event starts.",
    reminderDefaultLabel: "Default lead time",
    reminderDefaultHint: "Applies to new events.",
    reminderDesktopHint: "Desktop only.",
    holidayHeading: "Holidays",
    holidayDescription: "Public holidays are drawn as all-day items.",
    holidayColorLabel: "Holiday colour",
    holidayColorClear: "Default colour",
    holidayColorCustom: "Custom colour",
    holidayVisibleLabel: "Show holidays on the calendar",
  };

  function renderSchedule() {
    return render(
      <SettingsSchedule
        initialView="week"
        onInitialViewChange={vi.fn()}
        remindersEnabled
        onRemindersEnabledChange={vi.fn()}
        defaultLeadMinutes={10}
        onDefaultLeadMinutesChange={vi.fn()}
        leadOptions={[{ value: 10, label: "10 min" }]}
        holidayColor="#e03e3e"
        onHolidayColorChange={vi.fn()}
        defaultHolidayColor="#e03e3e"
        holidaysShown
        onHolidaysShownChange={vi.fn()}
        labels={SCHEDULE_LABELS}
      />,
    );
  }

  it("widens the two switches' hit area on narrow without redrawing the track", () => {
    renderSchedule();

    for (const name of [
      SCHEDULE_LABELS.reminderLabel,
      SCHEDULE_LABELS.holidayVisibleLabel,
    ]) {
      const track = screen.getByRole("switch", { name });
      // The track itself stays 36x20 on every width — the floor is a
      // transparent ::after, and only on narrow.
      expect(track).toHaveClass("relative", "h-5", "w-9");
      expect(track).toHaveClass(
        "max-md:after:h-[44px]",
        "max-md:after:w-[44px]",
        "max-md:after:content-['']",
      );
      expect(track).not.toHaveClass("min-h-11");
      expect(track).not.toHaveClass("max-md:min-h-11");
      // Unprefixed `after:` would also grow the Desktop hit area.
      for (const cls of Array.from(track.classList)) {
        expect(cls.startsWith("after:")).toBe(false);
      }
    }
  });

  it("sizes the holiday colour trigger and the lead-time select", () => {
    renderSchedule();

    const trigger = screen.getByRole("button", {
      name: SCHEDULE_LABELS.holidayColorLabel,
    });
    expectPhoneHeight(trigger, CARD_BTN_TAP, "py-0.5");
    // The card passes the constant in, so the pill must not add its own (#3252).
    // Off className, because classList would fold a repeat away.
    expect(
      trigger.className.split(/\s+/).filter((c) => c.startsWith("max-md:")),
    ).toEqual(CARD_BTN_TAP.split(" "));

    const select = screen.getByRole("combobox", {
      name: SCHEDULE_LABELS.reminderDefaultLabel,
    });
    expectPhoneHeight(select, CARD_BTN_TAP, "py-2");
  });

  it("sizes the display-name field and its save button", () => {
    render(
      <SettingsProfile
        displayName=""
        onDisplayNameChange={vi.fn()}
        email="a@example.com"
        error={null}
        notice={null}
        busy={false}
        onSubmit={vi.fn()}
        labels={{
          heading: "Profile",
          description: "How you appear.",
          displayNameLabel: "Display name",
          displayNameHelper: "Shown in the sidebar.",
          emailLabel: "Signed in as",
          submit: "Save",
          busy: "Saving…",
        }}
      />,
    );

    expectPhoneHeight(
      screen.getByLabelText("Display name"),
      CARD_BTN_TAP,
      "h-9",
    );
    expectPhoneHeight(
      screen.getByRole("button", { name: "Save" }),
      WRAP_BTN_TAP,
      "h-9",
    );
  });

  it("sizes the scan and delete-all buttons of the attachment sweep", () => {
    render(
      <AttachmentCleanupPanel
        labels={{
          heading: "Unused files",
          description: "Find files no note uses.",
          scan: "Find unused files",
          scanning: "Scanning…",
          rescan: "Scan again",
          summary: "1 of 2 files is unused.",
          nothing: "Nothing to delete.",
          deleteAll: "Delete 1 file",
          deleting: "Deleting…",
          listLabel: "Unused files",
          confirmMessage: "Delete 1 file?",
          confirmLabel: "Delete",
          cancelLabel: "Cancel",
        }}
        scan={{
          orphans: [{ path: "uid/a.png", size: 10, uploadedAt: null }],
          scanned: 2,
          referenced: 1,
          recent: 0,
        }}
        status="idle"
        error={null}
        outcome={null}
        onScan={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    for (const name of ["Scan again", "Delete 1 file"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        WRAP_BTN_TAP,
        "h-7",
      );
    }
  });
});

/*
 * Their height came from their padding or from a class of their own, so no
 * search for an old floor would have found them (#3215).
 */
describe("#3215 — the fields and choices that carried no floor before", () => {
  it("sizes the startup and day-start selects", () => {
    render(
      <>
        <SettingsGeneral
          value="last"
          onChange={vi.fn()}
          options={[{ value: "last", label: "Last section" }]}
          labels={{
            heading: "Startup",
            description: "What opens first.",
            sectionLabel: "Opens on",
          }}
        />
        <SettingsDayStart
          value={0}
          onChange={vi.fn()}
          labels={{
            heading: "Day start",
            description: "When a day begins.",
            hourLabel: "Hour",
            hint: "Applies from the next day.",
          }}
        />
      </>,
    );

    for (const name of ["Opens on", "Hour"]) {
      expectPhoneHeight(
        screen.getByRole("combobox", { name }),
        CARD_BTN_TAP,
        "py-2",
      );
    }
  });

  it("sizes the language options and the two status choices", () => {
    render(
      <>
        <SettingsLanguage
          language="en"
          onLanguageChange={vi.fn()}
          stacked
          labels={{
            heading: "Language",
            description: "Of the app.",
            english: "English",
            japanese: "Japanese",
          }}
        />
        <TodoStatusChoices
          value="NOT_STARTED"
          onChange={vi.fn()}
          labels={{ statusNotStarted: "Not started", statusDone: "Done" }}
          label="Status"
        />
      </>,
    );

    for (const name of ["English", "Japanese"]) {
      expectPhoneHeight(screen.getByRole("radio", { name }), CARD_BTN_TAP, "h-12");
    }
    for (const name of ["Not started", "Done"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        CARD_BTN_TAP,
        "min-h-11",
      );
    }
  });

  it("sizes the segments and lets the track be its gutter taller", () => {
    render(
      <SegmentedToggle
        options={[{ value: "a", label: "Event" }]}
        value="a"
        onChange={vi.fn()}
        label="Kind"
      />,
    );

    expectPhoneHeight(
      screen.getByRole("radio", { name: "Event" }),
      WRAP_BTN_TAP,
      "md:h-8",
    );
    const track = screen.getByRole("radiogroup", { name: "Kind" });
    expect(track).toHaveClass("p-0.5");
    expect(track.className).not.toContain("lumen-control-narrow");
  });

  it("sizes the todo dialog's name field and its two buttons", () => {
    render(
      <TodoAddDialog
        open
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        labels={{
          title: "New todo",
          titleLabel: "Name",
          cancel: "Cancel",
          submit: "Add",
          close: "Close",
        }}
      />,
    );

    for (const control of [
      screen.getByLabelText("Name"),
      screen.getByRole("button", { name: "Cancel" }),
      screen.getByRole("button", { name: "Add" }),
    ]) {
      expectPhoneHeight(control, CARD_BTN_TAP, "py-1.5");
    }
    expectPhoneHeight(
      screen.getByRole("button", { name: "Close" }),
      ICON_TAP_NARROW,
      "size-8",
    );
  });

  it("sizes the item panel's edit form and its edit-detail button", () => {
    render(
      <ItemActionPopover
        position={{ x: 10, y: 10 }}
        summary={<p>Gym</p>}
        label="Item actions"
        onClose={vi.fn()}
        onEditDetail={vi.fn()}
        editDetailLabel="Edit detail"
        quickEdit={{
          value: { title: "Gym", date: "2026-08-20", start: "09:00" },
          labels: {
            hint: "Double-click to edit",
            title: "Title",
            date: "Date",
            start: "Start",
            end: "End",
            save: "Save",
            cancel: "Cancel",
          },
          onCommit: vi.fn(),
        }}
      />,
    );

    expectPhoneHeight(
      screen.getByRole("button", { name: "Edit detail" }),
      CARD_BTN_TAP,
      "py-1.5",
    );
    fireEvent.doubleClick(screen.getByText("Gym"));
    for (const control of [
      screen.getByLabelText("Title"),
      screen.getByLabelText("Date"),
      screen.getByLabelText("Start"),
      screen.getByRole("button", { name: "Cancel" }),
      screen.getByRole("button", { name: "Save" }),
    ]) {
      expectPhoneHeight(control, CARD_BTN_TAP, "py-1");
    }
  });

  it("sizes the two buttons under a link's preview", () => {
    render(
      <ItemLinkPreviewCard
        dialogLabel="Link"
        kindLabel="Event"
        kindIcon={null}
        title="Dentist"
        unlinkLabel="Remove link"
        onUnlink={vi.fn()}
        openAction={{ label: "Open", icon: null, onPress: vi.fn() }}
      />,
    );

    for (const name of ["Open", "Remove link"]) {
      expectPhoneHeight(
        screen.getByRole("button", { name }),
        CARD_BTN_TAP,
        "py-1",
      );
    }
  });

  it("sizes the sign-in fields, the eye toggle and the text links", () => {
    render(
      <>
        <AuthCard
          email=""
          onEmailChange={vi.fn()}
          password=""
          onPasswordChange={vi.fn()}
          error={null}
          busy={false}
          onSubmit={vi.fn()}
          onForgotPassword={vi.fn()}
          labels={{
            productName: "Life Editor",
            tagline: "A personal tool.",
            signIn: "Sign in",
            email: "Email",
            emailPlaceholder: "",
            password: "Password",
            showPassword: "Show the password",
            hidePassword: "Hide the password",
            busy: "Signing in…",
            forgotPassword: "Forgot it?",
          }}
        />
        <PasswordResetRequestCard
          email=""
          onEmailChange={vi.fn()}
          error={null}
          notice={null}
          busy={false}
          onSubmit={vi.fn()}
          onBack={vi.fn()}
          labels={{
            productName: "Life Editor",
            tagline: "A personal tool.",
            heading: "Reset",
            description: "We send a link.",
            email: "Reset email",
            emailPlaceholder: "",
            submit: "Send",
            busy: "Sending…",
            back: "Back to sign-in",
          }}
        />
      </>,
    );

    for (const name of ["Email", "Password", "Reset email"]) {
      expectPhoneHeight(screen.getByLabelText(name), CARD_BTN_TAP, "md:h-10");
    }
    expectPhoneHeight(
      screen.getByRole("button", { name: "Show the password" }),
      ICON_TAP_NARROW,
      "md:size-7",
    );
    for (const name of ["Forgot it?", "Back to sign-in"]) {
      expect(screen.getByRole("button", { name })).toHaveClass(
        ...CARD_BTN_TAP.split(" "),
      );
    }
  });
});

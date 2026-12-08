import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { AppShell, type AppShellSection } from "../src/components";

/*
 * W5 app shell — responsive single shell. The wide↔narrow switch is driven
 * by useMediaQuery; we mock matchMedia to pin each layout deterministically
 * (jsdom otherwise has no matchMedia → the hook's wide fallback).
 */

const Dot = () => <span data-testid="icon">•</span>;

const SECTIONS: AppShellSection[] = [
  { id: "todos", label: "Todos", icon: <Dot /> },
  { id: "daily", label: "Daily", icon: <Dot /> },
  { id: "notes", label: "Notes", icon: <Dot /> },
  { id: "schedule", label: "Schedule", icon: <Dot /> },
  { id: "settings", label: "Settings", icon: <Dot /> },
  { id: "trash", label: "Trash", icon: <Dot /> },
];

const LABELS = {
  appName: "Life Editor",
  collapse: "Collapse sidebar",
  expand: "Expand sidebar",
  signOut: "Sign out",
  more: "More",
  moreTitle: "More",
  moreClose: "Close",
};

function mockMatchMedia(matches: boolean) {
  // A bare vi.fn() is untyped, so the partial stub needs no suppression;
  // `satisfies` keeps the shape checked against the real interface (#711).
  window.matchMedia = vi.fn().mockReturnValue({
    matches,
    media: "",
    addEventListener: () => {},
    removeEventListener: () => {},
  } satisfies Partial<MediaQueryList>);
}

function renderShell(props?: Partial<Parameters<typeof AppShell>[0]>) {
  const onNavigate = vi.fn();
  const onSignOut = vi.fn();
  render(
    <AppShell
      sections={SECTIONS}
      activeSection="todos"
      onNavigate={onNavigate}
      userEmail="user@example.com"
      onSignOut={onSignOut}
      labels={LABELS}
      {...props}
    >
      <p>section body</p>
    </AppShell>,
  );
  return { onNavigate, onSignOut };
}

afterEach(() => {
  // @ts-expect-error — clear the stub between tests.
  delete window.matchMedia;
  localStorage.clear();
});

describe("AppShell (wide)", () => {
  it("renders the sidebar with sections, children and footer chrome", () => {
    mockMatchMedia(true);
    const { onNavigate, onSignOut } = renderShell();

    expect(screen.getByText("section body")).toBeInTheDocument();
    // section nav items are buttons with aria-label = section label
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(onNavigate).toHaveBeenCalledWith("schedule");

    // #2216: no command palette row in the sidebar footer any more.
    expect(
      screen.queryByRole("button", { name: /command palette/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("collapses and expands the sidebar", () => {
    mockMatchMedia(true);
    renderShell();
    // starts expanded → a collapse control is shown
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    // now an expand control is shown
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }),
    ).toBeInTheDocument();
  });

  it("renders the v2 header slot above the section body", () => {
    mockMatchMedia(true);
    renderShell({ header: <div data-testid="header">section header</div> });
    const header = screen.getByTestId("header");
    const body = screen.getByText("section body");
    expect(header).toBeInTheDocument();
    // §4: the header precedes the main row in the content column, so the
    // panel (a flex sibling of <main>) can only open BELOW the divider.
    expect(
      header.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("AppShell (narrow)", () => {
  it("does not render the v2 header slot (mobile layout unchanged)", () => {
    mockMatchMedia(false);
    renderShell({ header: <div data-testid="header">section header</div> });
    expect(screen.queryByTestId("header")).not.toBeInTheDocument();
  });

  it("renders bottom tabs and a More sheet for overflow sections", () => {
    mockMatchMedia(false);
    const { onNavigate } = renderShell();

    expect(screen.getByText("section body")).toBeInTheDocument();
    // first 4 sections are fixed tabs; settings/trash overflow into More
    const more = screen.getByRole("button", { name: "More" });
    expect(more).toBeInTheDocument();

    fireEvent.click(more);
    const sheet = screen.getByRole("dialog", { name: "More" });
    fireEvent.click(within(sheet).getByRole("button", { name: /Trash/ }));
    expect(onNavigate).toHaveBeenCalledWith("trash");
  });

  it("honours an explicit mobileSections order for the fixed tabs vs More overflow", () => {
    mockMatchMedia(false);
    // Wide sidebar order = mainline 5 + utility 2; Mobile promotes Work /
    // Analytics ahead of Connect (target-IA: fixed 4 = schedule/materials/
    // work/analytics, More = connect/settings/trash).
    const MAIN: AppShellSection[] = [
      { id: "schedule", label: "Schedule", icon: <Dot /> },
      { id: "materials", label: "Materials", icon: <Dot /> },
      { id: "connect", label: "Connect", icon: <Dot /> },
      { id: "work", label: "Work", icon: <Dot /> },
      { id: "analytics", label: "Analytics", icon: <Dot /> },
    ];
    const UTILITY: AppShellSection[] = [
      { id: "settings", label: "Settings", icon: <Dot /> },
      { id: "trash", label: "Trash", icon: <Dot /> },
    ];
    const MOBILE: AppShellSection[] = [
      MAIN[0], // schedule
      MAIN[1], // materials
      MAIN[3], // work
      MAIN[4], // analytics
      MAIN[2], // connect
      UTILITY[0], // settings
      UTILITY[1], // trash
    ];
    const onNavigate = vi.fn();
    render(
      <AppShell
        sections={MAIN}
        utilitySections={UTILITY}
        mobileSections={MOBILE}
        activeSection="schedule"
        onNavigate={onNavigate}
        userEmail="user@example.com"
        onSignOut={vi.fn()}
        labels={LABELS}
      >
        <p>section body</p>
      </AppShell>,
    );

    // Fixed tabs = first 4 of mobileSections → Work is a top-level tab...
    expect(
      screen.getByRole("button", { name: "Analytics" }),
    ).toBeInTheDocument();
    // ...and Connect sank into More (not a fixed tab).
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "More" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Connect" }));
    expect(onNavigate).toHaveBeenCalledWith("connect");
  });
});

/*
 * iOS safe areas (#791). These assert CLASS NAMES, which is unusual here and
 * deliberate: jsdom has no layout and never resolves env(), so the only thing
 * a unit test can hold still is WHICH element declares each inset. The failure
 * this guards is exactly that — the shell root shipped with left/right but no
 * top, so the narrow header row painted under the iPhone status bar in the
 * home-screen PWA. Whether the resulting pixels look right stays a real-device
 * check (issue DoD); this only keeps the declarations from going missing again.
 */
describe("AppShell (narrow) — safe-area insets", () => {
  const shellRoot = () => {
    const root = document.querySelector("main")?.parentElement;
    if (!root) throw new Error("narrow shell root not found");
    return root;
  };

  it("clears the status bar and the display cutout on the shell root", () => {
    mockMatchMedia(false);
    renderShell();
    const cls = shellRoot().className;

    // `viewport-fit=cover` puts the top of this box under the clock, so the
    // shell — not the section body — has to step out of the status bar.
    // Through --app-top-inset, which is the status bar inset plus, in the
    // upright iOS home-screen app only, the strip that clears its fade
    // (tokens.css; the token's own shape is pinned in tokensAppTopInset).
    expect(cls).toContain("pt-[var(--app-top-inset)]");
    expect(cls).toContain("pl-[env(safe-area-inset-left)]");
    expect(cls).toContain("pr-[env(safe-area-inset-right)]");
  });

  it("reserves the home-indicator strip on the bottom bar and nowhere else", () => {
    mockMatchMedia(false);
    renderShell();
    const owners = [
      shellRoot(),
      screen.getByRole("navigation", { name: "More" }),
    ].filter((el) => el.className.includes("safe-area-inset-bottom"));

    // One strip, one padding. The bottom inset is reserved exactly once, and
    // the bar (per its own doc) is that single owner; a second reservation on
    // the root would stack two paddings for the same 34px of screen.
    expect(owners).toHaveLength(1);
    expect(owners[0].tagName).toBe("NAV");
  });

  it("takes its height from the shared shell token, capped by its host's frame", () => {
    mockMatchMedia(false);
    renderShell();

    // #1037: the iOS home-screen app hands out a small viewport one status bar
    // SHORT of the screen, so a literal `h-[100svh]` ends the shell above the
    // bottom edge and leaves a blank band under the tab bar. The token carries
    // that correction (tokens.css) and the host's `body { min-height }` reads
    // the same one — inlining either side back to `100svh` re-splits them.
    //
    // #2622: the host stacks the offline / new-version banners above the
    // shell inside a frame of the same token (web/src/App.tsx). Without the
    // cap, a banner pushed the bottom tab bar a banner's height off screen.
    const cls = shellRoot().className.split(/\s+/);
    expect(cls).toContain("h-[var(--app-shell-height)]");
    expect(cls).toContain("max-h-full");
    expect(cls).not.toContain("h-screen");
  });
});

/*
 * #2622 on the wide shell: it fills the host's frame outright. The Desktop
 * root was `h-screen`, which under a banner made the page taller than the
 * window and cut off the bottom of every section.
 */
describe("AppShell (wide) — height", () => {
  it("fills its host's frame instead of sizing itself to the screen", () => {
    mockMatchMedia(true);
    renderShell();
    const root = document.body.firstElementChild?.firstElementChild;
    if (!root) throw new Error("wide shell root not found");
    const cls = root.className.split(/\s+/);
    expect(cls).toContain("h-full");
    expect(cls).not.toContain("h-screen");
  });
});

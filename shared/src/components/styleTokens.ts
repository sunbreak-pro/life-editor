/*
 * Shared Tailwind class-string tokens (C5 dedup). These strings must stay
 * inside a Tailwind-scanned root (web/src/index.css declares
 * `@source ../../shared/src`), otherwise the utilities they name would not
 * be generated.
 */

/** Focus-visible ring with bg offset — the standard interactive affordance. */
export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent focus-visible:ring-offset-2 focus-visible:ring-offset-lumen-bg";

/** Offset-less ring for tight inline controls. */
export const FOCUS_RING_TIGHT =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

/**
 * Focus affordance for accent-FILLED controls (primary buttons, the FAB).
 *
 * FOCUS_RING is wrong on these in two ways, which together read as white lines
 * running inside the Save button (#880):
 *
 * 1. Its ring color IS the control's own fill. The ring lands outside the
 *    button and merges with it, so the button looks bigger than it is and the
 *    offset gap looks like a line carved inside it rather than a gap around it.
 * 2. It paints that gap `lumen-bg` — the page background — but these controls
 *    sit on `lumen-bg-secondary` (settings blocks) or `lumen-bg-subsidebar`
 *    (the mobile drawer). A hardcoded gap color can only ever match one
 *    surface; everywhere else it shows up as a stray lighter band.
 *
 * `outline` fixes both. Its offset gap is genuinely transparent, so it shows
 * whatever surface is actually behind the control, and the outline color
 * contrasts with the fill instead of repeating it.
 */
export const FOCUS_RING_ON_ACCENT =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lumen-text";

/**
 * Focus ring for text fields (input / textarea / select). Drawn inside the
 * field's edge, because a ring outside it is clipped by any scrolling parent
 * the field touches without padding (#3023). Buttons keep FOCUS_RING*.
 */
export const FIELD_FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumen-accent";

/**
 * A multi-line field that sets its own `min-h-*` (#2427). Everything FIELD is
 * except the phone floor: `cn` is a plain join, so a second `min-height` would
 * lose to the `max-md:` one on a phone whatever order they were passed in.
 */
export const FIELD_MULTILINE = `w-full rounded-lumen-md border border-lumen-border bg-lumen-bg px-2.5 py-2 text-sm text-lumen-text ${FIELD_FOCUS_RING}`;

/**
 * Standard form-field shell (schedule editors). `max-md:min-h-11` is the 44px
 * floor on a phone (#2427); it adds height only, so no row gets wider for it.
 */
export const FIELD = `${FIELD_MULTILINE} max-md:min-h-11`;

/**
 * An item's title field in the editors and the add forms: one rule under the
 * text instead of a box (#3024). Shape only — each field adds its own text
 * size, weight, vertical padding and phone floor, because those stay what
 * they were per field and `cn` cannot override a size already in here.
 *
 * The resting rule is 2px in the strong border colour (#3035): at 1px in the
 * plain border colour it sat about 1.3:1 against the dark surface, and with
 * the box gone the rule is the only thing that marks the field.
 *
 * Focus thickens the rule to 3px accent rather than drawing a ring. The extra
 * pixel is an inset shadow sitting on the 2px border, so the field's box does
 * not grow and the row under it does not move. Preflight already zeroes the
 * other three borders.
 */
export const TITLE_LINE_FIELD =
  "w-full rounded-none border-b-2 border-lumen-border-strong bg-transparent px-0.5 text-lumen-text focus-visible:outline-none focus-visible:border-lumen-accent focus-visible:shadow-[inset_0_-1px_0_0_var(--color-lumen-accent)]";

/** The add forms' title field (#3024): TITLE_LINE_FIELD at FIELD's size. */
export const FORM_TITLE_FIELD = `${TITLE_LINE_FIELD} py-2 text-sm max-md:min-h-11`;

/**
 * A count hung on a button's top-right corner (#1639, #2980): the tag filter,
 * the hidden repeats and the hidden holidays on the schedule toolbar all wear
 * this one, so the three numbers read as the same kind of mark. The button
 * must be `relative`; the badge should be `aria-hidden`, with the count in the
 * button's name instead, so a screen reader hears it once.
 *
 * Opaque accent fill (§5: no transparency on a surface that has to stay
 * legible over the toolbar), `tabular-nums` so 1 and 2 do not shift its width,
 * and a 1rem floor so a single digit is still a circle. It overhangs the
 * corner by 0.25rem on both axes, which the toolbar's gaps absorb; the
 * horizontal overhang has to stay that small so it never reaches the next
 * button. `pointer-events-none` because the overhanging part sits outside the
 * button and must not swallow a press meant for the gap or a neighbour.
 */
export const COUNT_BADGE =
  "pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-lumen-accent px-1 text-[0.625rem] font-semibold leading-none text-lumen-on-accent tabular-nums";

/**
 * The two colour states of an outlined toolbar toggle (#466, #1626, #1173,
 * #3065): the schedule toolbar's repeat, holiday and tag-filter buttons.
 *
 * Pass exactly one of the pair, chosen by the state, and keep colour out of
 * the button's shape class. `cn` is a plain join, so adding the ON classes on
 * top of a shape that already names a border and text colour leaves the
 * winner to Tailwind's emit order, and the grey one won: the holiday and
 * filter buttons kept a grey frame and grey words while on (#3065).
 */
export const TOOLBAR_TOGGLE_OFF =
  "border-lumen-border-strong text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text";

/** See TOOLBAR_TOGGLE_OFF. */
export const TOOLBAR_TOGGLE_ON =
  "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent";

/** Caption label above a FIELD input. */
export const FIELD_LABEL = "text-xs text-lumen-text-secondary";

/**
 * Minimum hit area for a small control (2026-08-02).
 *
 * styles/tokens.css already floors icon-ONLY buttons via `:has()`, so reach for
 * this only where that selector cannot: a control that pairs a glyph with a
 * label, or one that is not a <button>/<a>. Applying it on top of the CSS floor
 * is harmless — same custom property, same result.
 *
 * The floor is rem, so it tracks the Settings font-size step (see the token's
 * note in tokens.css).
 */
export const TAP_TARGET =
  "inline-flex items-center justify-center min-h-lumen-tap-min min-w-lumen-tap-min";

/**
 * Narrow-only floor for an icon-only control (#2673).
 *
 * The size is one token, `--spacing-lumen-tap-touch` in styles/tokens.css, so
 * no call site writes the number. Labelled buttons, rows and fields do NOT use
 * this: they keep `max-md:min-h-11`. Two of these side by side also close
 * their gap below `md` (`max-md:gap-0`) — each box is already a finger wide,
 * so the gap is air the row can give back, and at zero the boxes meet without
 * overlapping.
 */
export const ICON_TAP_NARROW =
  "max-md:min-h-lumen-tap-touch max-md:min-w-lumen-tap-touch";

/**
 * Narrow-only 44px floor for a control whose PAINTED size is a mouse size
 * (#1562).
 *
 * The settings cards, the trash actions and the tag panel all reach for
 * <Button size="md"> — 36px tall, which is right on Desktop and under the
 * touch floor on a phone. The size table itself cannot move: it feeds 15
 * Desktop call sites. So the floor is applied per call site, conditionally,
 * exactly as #1512 did for the shared chrome (see ConfirmDialog).
 *
 * `min-h-*` and never `h-11`: `cn` is a plain string join, so two utilities
 * for one property are settled by Tailwind's emit order rather than by call
 * order (rules/frontend.md §Gotchas, #830). `min-height` is a different
 * property from `height`, so it wins outright.
 *
 * Height only. Every consumer is a labelled button that is already wider than
 * 44px; an icon-only control takes ICON_TAP_NARROW instead.
 */
export const CARD_BTN_TAP = "max-md:min-h-11";

/**
 * Invisible hit-area extension up to the 44px mobile floor (#1039).
 *
 * TAP_TARGET floors the control's own BOX, which is the right answer wherever
 * the box is free to grow. In a dense row it is the wrong one: the mobile tab
 * band was shrunk precisely so it would stop eating the page, and flooring the
 * painted box back to 44px would undo the change it was asked for. This leaves
 * the box alone and hangs a transparent `::after` over it instead, centred
 * vertically at the full 44px — so the band reads smaller and taps larger.
 *
 * `inset-x-0` holds the extension to the control's OWN width, so a row of
 * segments never reaches over its neighbours; it only claims the empty space
 * directly above and below the row. That is what makes it safe in the tab band
 * (the header's own padding above and the page gutter below are each wider
 * than the ~6px it overhangs) and unsafe on a control that sits flush against
 * something tappable — check the surroundings before reusing it.
 *
 * BottomSheet's close button solves the same problem the other way (a full-size
 * box pulled back with negative margins). Use that when the control is alone in
 * its row; use this when several sit side by side and their heights are what
 * set the row's height.
 */
export const TAP_TARGET_TALL =
  "relative after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']";

/**
 * Narrow-only 44px hit area for a small toggle TRACK (#2517).
 *
 * The settings switches are a 36x20 track with a sliding thumb: growing the box
 * would redraw the control, and Desktop must not move at all. So the track
 * keeps its size and a transparent `::after` hangs a 44x44 square centred on
 * it, on BOTH axes — unlike TAP_TARGET_TALL, whose `inset-x-0` keeps the
 * control's own width, which here is the 36px that falls short.
 *
 * px rather than rem on purpose: the floor is a finger, not text, and the
 * Settings font-size step would otherwise move it (FrequencyEditor's weekday
 * chips made the same call). The caller must already be `relative` — the
 * track is, because the thumb is positioned inside it. It overhangs ~12px
 * above and below, so it is only safe where the neighbours sit further away
 * than that (the settings rows use `gap-3` and nothing tappable beside).
 */
export const SWITCH_TAP_NARROW =
  "max-md:after:absolute max-md:after:left-1/2 max-md:after:top-1/2 max-md:after:h-[44px] max-md:after:w-[44px] max-md:after:-translate-x-1/2 max-md:after:-translate-y-1/2 max-md:after:content-['']";

/**
 * Disabled treatment for accent-FILLED buttons (#1474).
 *
 * `disabled:opacity-50` was the wrong lever. Opacity only composites the fill
 * against whatever is behind it — it keeps the HUE, and the hue is the entire
 * signal a user reads as "this is the primary action". In dark theme it is
 * worst: the accent is a pale indigo, so 50% of it over the card lands close
 * enough to the enabled fill to be indistinguishable. `cursor: not-allowed`
 * was the only honest cue, and it is invisible until the pointer is already
 * on the control.
 *
 * Changing the hue instead of the alpha is what "not pressable" actually looks
 * like: the fill drops to the sunken surface and the label to the tertiary
 * text tier. Measured against the tokens (light / dark):
 *   - label on the new fill      3.72:1 / 4.90:1  (legible)
 *   - new fill against a card    1.07:1 / 1.21:1  (nearly invisible on its own)
 *   - the ring against a card    1.46:1 / 1.85:1
 * That middle row is why the ring is here rather than being decoration: the
 * sunken surface is a recess, so without it the button's BOX disappears into
 * the card and the control stops looking like a control at all. It is a ring
 * (a box-shadow) and not a border so nothing reflows on the state change.
 *
 * Both `disabled:hover:` entries are load-bearing, not belt-and-braces.
 * `:hover` still matches a disabled button — that is exactly why
 * `disabled:cursor-not-allowed` works — and `.hover\:x:hover` and
 * `.disabled\:y:disabled` are both specificity (0,2,0), a tie broken by source
 * order. Without the (0,3,0) overrides, hovering a dead button repaints it
 * accent again.
 */
export const DISABLED_FILLED_BTN =
  "disabled:cursor-not-allowed disabled:bg-lumen-surface-sunken disabled:text-lumen-text-tertiary disabled:ring-1 disabled:ring-inset disabled:ring-lumen-border-strong disabled:hover:bg-lumen-surface-sunken disabled:hover:opacity-100";

/**
 * The house "in flight" spinner (#1804).
 *
 * `disabled` and "working" were sharing one look. Six screens had already
 * written the same three utilities by hand next to a LoaderCircle, and the
 * one that had not — NotePasswordDialog — raised `aria-busy` and nothing
 * else, so the state reached a screen reader and no one else. This is that
 * hand-written trio, named once, so a busy control is spelled the same way
 * everywhere and the next one cannot quietly ship without a cue.
 *
 * `motion-reduce:animate-none` is not optional decoration. A spinner is the
 * one animation that carries the whole message, so when it stops the label
 * beside it has to say "working" in words — which is why <Button busy> takes
 * a `busyLabel` rather than spinning a silent glyph on its own.
 *
 * Size is the caller's: h-3.5 on a size="sm" control, h-4 on md/lg.
 */
export const BUSY_SPINNER = "animate-spin motion-reduce:animate-none";

/**
 * Content left on screen while a refresh replaces it (#1804).
 *
 * The other half of the busy problem. A control that is working can say so in
 * a spinner; a LIST that is re-fetching has no control to put one on. The
 * notes list (NotesSidebarList) keeps its title matches up while the body half
 * of a search is still in flight, rather than flashing a skeleton over them.
 * `aria-busy` alone would leave those rows looking like the finished answer to
 * anyone watching the screen.
 *
 * Dimming rather than covering, because the stale rows are still the best
 * answer available — they just should not read as settled. `opacity-60` is
 * the same dim the auth cards already put over their fields while a submit is
 * in flight, so "this region is waiting" looks the same everywhere.
 *
 * Add `pointer-events-none` alongside it where the region also has to stop
 * accepting input; this token only changes how it reads.
 */
export const BUSY_STALE =
  "opacity-60 transition-opacity motion-reduce:transition-none";

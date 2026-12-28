/*
 * Shared Tailwind class-string tokens (C5 dedup). These strings must stay
 * inside a Tailwind-scanned root (web/src/index.css declares
 * `@source ../../shared/src`), otherwise the utilities they name would not
 * be generated.
 */

/**
 * The standard focus ring. styles/tokens.css draws it inside the control's edge
 * (#3176), so it carries no offset: a gap would have to be painted in one
 * surface's color and would show as a stray band on every other surface.
 */
export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

/**
 * Same ring as FOCUS_RING since #3176 took the offset away. Both names stay
 * because the call sites are many.
 */
export const FOCUS_RING_TIGHT = FOCUS_RING;

/**
 * Focus affordance for controls FILLED with the accent or danger color (primary
 * buttons, the FAB).
 *
 * The accent ring cannot be seen on these (#880): it is drawn inside the edge,
 * where its color is the control's own fill. This line takes the label's color
 * instead, which already has to contrast with the fill.
 *
 * An `outline` rather than a ring, because a ring starts at the very edge and
 * would read as a border. The offset is measured outward from the edge, so
 * -4px leaves 2px of fill around the 2px line. Never pair it with
 * `focus-visible:outline-none`, which would remove it.
 */
export const FOCUS_RING_ON_ACCENT =
  "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-lumen-on-accent";

/**
 * Focus ring for text fields (input / textarea / select). Drawn inside the
 * field's edge, because a ring outside it is clipped by any scrolling parent
 * the field touches without padding (#3023).
 */
export const FIELD_FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumen-accent";

/*
 * The phone's control heights (#3215). One number,
 * `--spacing-lumen-control-narrow` in styles/tokens.css, for what is drawn and
 * for what can be pressed alike, so nothing hangs a larger hit area over these.
 *
 * Every class is `max-md:`, which Tailwind emits after all unprefixed
 * utilities. A Desktop size may therefore stay on the same element (`h-9 py-2`,
 * `size-8`, `min-h-11`) and loses on a phone only. A second `max-md:` height,
 * size or vertical padding may not: `cn` is a plain join, emit order picks the
 * winner, and `max-md:*-lumen-tap-touch` is one that beats these.
 *
 * Height and min-height are both named because the size being replaced can sit
 * in either, and one does not override the other.
 *
 * Exactly one of these per element. None belongs on a row of a list, a calendar
 * day, or a multi-line field; those keep a height of their own.
 */

/**
 * A labelled control that is always one line: a button, a tab, a chip, a link,
 * a select, a text field, and the bordered frame around a bare input.
 */
export const CARD_BTN_TAP =
  "max-md:h-lumen-control-narrow max-md:min-h-lumen-control-narrow max-md:py-0";

/**
 * CARD_BTN_TAP for a label that may wrap: the same height while it is one line,
 * and the box grows with the second line where a fixed height would let the
 * text spill over the border.
 */
export const WRAP_BTN_TAP =
  "max-md:h-auto max-md:min-h-lumen-control-narrow max-md:py-0.5";

/**
 * An icon-only control: a square of that height, on a box that already centres
 * its glyph. The padding goes on every side, or a `p-2` box would leave the
 * glyph less room than its own size. Side by side these close their gap on a
 * phone (`max-md:gap-0`), so the width goes to the row's title.
 */
export const ICON_TAP_NARROW =
  "max-md:size-lumen-control-narrow max-md:min-h-lumen-control-narrow max-md:min-w-lumen-control-narrow max-md:p-0";

/**
 * The bare input inside a frame that carries CARD_BTN_TAP. It fills the frame
 * instead of repeating the height, which would push it past the frame's border.
 */
export const FRAMED_FIELD_NARROW =
  "max-md:h-full max-md:min-h-0 max-md:py-0";

/**
 * One segment of a track that has a `p-0.5` gutter. The 0.25rem taken off is
 * that gutter above and below, so it is the TRACK that measures one control. A
 * floor rather than a height, so a label that wraps still grows the segment.
 *
 * The `::after` covers the gutter, which makes the whole height of the track
 * pressable. It reaches no further: in a track that wraps into two rows the gap
 * is as wide as the gutter, so it stops at the neighbour's edge.
 */
export const SEGMENT_NARROW =
  "max-md:h-auto max-md:min-h-[calc(var(--spacing-lumen-control-narrow)-0.25rem)] max-md:py-0.5 max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-0.5 max-md:after:content-['']";

/**
 * A multi-line field that sets its own `min-h-*` (#2427). Everything FIELD is
 * except the phone height: `cn` is a plain join, so a second `min-height` would
 * lose to the `max-md:` one on a phone whatever order they were passed in.
 */
export const FIELD_MULTILINE = `w-full rounded-lumen-md border border-lumen-border bg-lumen-bg px-2.5 py-2 text-sm text-lumen-text ${FIELD_FOCUS_RING}`;

/**
 * Standard one-line form-field shell (schedule editors). It already carries the
 * phone height, so a call site adds none.
 */
export const FIELD = `${FIELD_MULTILINE} ${CARD_BTN_TAP}`;

/**
 * An item's title field in the editors and the add forms: one rule under the
 * text instead of a box (#3024). Shape only — each field adds its own text
 * size, weight, vertical padding and phone height, because those differ per
 * field and `cn` cannot override a size already in here.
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
export const FORM_TITLE_FIELD = `${TITLE_LINE_FIELD} py-2 text-sm ${CARD_BTN_TAP}`;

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
 * Invisible hit-area extension to 2.75rem (#1039), for a small control whose
 * own box would set the height of its row if it grew.
 *
 * Not for a one-line control on a phone: since #3215 those are pressed at the
 * height they are drawn at, and the segmented tracks that used this carry
 * SEGMENT_NARROW instead.
 *
 * `inset-x-0` holds the extension to the control's OWN width, so it claims only
 * the space directly above and below. That is safe where the space is empty and
 * unsafe on a control that sits flush against something tappable, so check the
 * surroundings before reusing it.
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
 * #3215 left this alone. A switch is not a one-line control: nothing about it
 * is drawn at that height, and without the square its press area is the 20px
 * track.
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

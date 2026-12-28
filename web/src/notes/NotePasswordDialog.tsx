import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import {
  BUSY_SPINNER,
  CARD_BTN_TAP,
  DISABLED_FILLED_BTN,
  FOCUS_RING,
  FOCUS_RING_ON_ACCENT,
  NoticePanel,
  WRAP_BTN_TAP,
} from "@life-editor/shared";

/*
 * Note password dialog (S3, required incl. UI). Wires the shared
 * DataService-backed actions exposed on `useNotesUnifiedContext`:
 * setNotePassword / removeNotePassword / verifyNotePassword.
 *
 * Accessibility (CLAUDE.md §6 / coding-principles):
 *   - role="dialog" + aria-modal + labelled by the heading
 *   - opaque surface (lumen-bg, no transparency on the panel — only the
 *     scrim is dimmed) so nothing silently falls transparent
 *   - Escape closes; focus moves to the first field on open and is
 *     restored to the opener on close
 *   - inputs are plain controlled <input>s — no keydown handlers that
 *     could swallow IME composition (`isComposing`); submission is via a
 *     real <form onSubmit> + button so Enter mid-composition is safe
 *   - all visible text is injected via the `labels` prop (i18n stays in
 *     the host shell, never a useTranslation() inside this component)
 *   - Tab-cycle focus trap is intentionally deferred — aria-modal + few
 *     controls make it low-risk for S3
 */

// Shared focus-visible ring (lumen tokens only — no hardcoded colors).

export type NotePasswordMode = "set" | "remove" | "verify";

export interface NotePasswordDialogLabels {
  setTitle: string;
  removeTitle: string;
  verifyTitle: string;
  passwordLabel: string;
  currentPasswordLabel: string;
  confirmPasswordLabel: string;
  submit: string;
  /** Replaces `submit` while the write is in flight (#1804). */
  busy: string;
  cancel: string;
  mismatch: string;
  wrongPassword: string;
  required: string;
  saveFailed: string;
  /**
   * Shown in "set" mode only, above the fields (#1843 / D-20260922-materials-1):
   * a locked body is not fetched at all (#1763), so it leaves the screen the
   * moment the password is saved, and nothing can recover a forgotten one.
   */
  setWarning: string;
}

interface NotePasswordDialogProps {
  mode: NotePasswordMode;
  labels: NotePasswordDialogLabels;
  onSubmit: (password: string) => Promise<void>;
  onClose: () => void;
}

export function NotePasswordDialog({
  mode,
  labels,
  onSubmit,
  onClose,
}: NotePasswordDialogProps) {
  const headingId = useId();
  const errId = useId();
  const warningId = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    firstFieldRef.current?.focus();
    return () => {
      openerRef.current?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const title =
    mode === "set"
      ? labels.setTitle
      : mode === "remove"
        ? labels.removeTitle
        : labels.verifyTitle;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!password.trim()) {
      setError(labels.required);
      return;
    }
    if (mode === "set" && password !== confirm) {
      setError(labels.mismatch);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(password);
      onClose();
    } catch {
      // `verify` rejects only on a real password mismatch (NotesView
      // throws "wrong-password"), so that path keeps the mismatch
      // wording. `set`/`remove` reject only when the DataService write
      // itself failed — that is NOT a "password required" / "wrong
      // password" condition, so surface a dedicated save-failure message
      // instead of the misleading `required` text.
      setError(mode === "verify" ? labels.wrongPassword : labels.saveFailed);
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={mode === "set" ? warningId : undefined}
        className="w-full max-w-sm rounded-lg border border-lumen-border bg-lumen-bg p-5 shadow-xl"
      >
        <h2
          id={headingId}
          className="mb-4 text-base font-semibold text-lumen-text"
        >
          {title}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "set" && (
            // Before the fields, so it is read before a password is typed —
            // this is the confirmation the decision asked for, and the submit
            // below is the act of accepting it. "status", not the warning
            // tone's default "alert": it is part of the dialog, already read
            // through aria-describedby, and the error line keeps the alert.
            <NoticePanel
              id={warningId}
              variant="text"
              tone="warning"
              role="status"
              message={labels.setWarning}
            />
          )}
          <label className="block text-sm text-lumen-text-secondary">
            {mode === "verify" || mode === "remove"
              ? labels.currentPasswordLabel
              : labels.passwordLabel}
            <input
              ref={firstFieldRef}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={
                mode === "set" ? "new-password" : "current-password"
              }
              aria-invalid={!!error || undefined}
              aria-describedby={error ? errId : undefined}
              className={`mt-1 w-full rounded-md border border-lumen-border bg-lumen-bg px-2 py-1.5 text-sm text-lumen-text ${CARD_BTN_TAP} ${FOCUS_RING}`}
            />
          </label>

          {mode === "set" && (
            <label className="block text-sm text-lumen-text-secondary">
              {labels.confirmPasswordLabel}
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                aria-invalid={!!error || undefined}
                aria-describedby={error ? errId : undefined}
                className={`mt-1 w-full rounded-md border border-lumen-border bg-lumen-bg px-2 py-1.5 text-sm text-lumen-text ${CARD_BTN_TAP} ${FOCUS_RING}`}
              />
            </label>
          )}

          {error && (
            // Text variant (#1278): a max-w-sm dialog of two stacked fields
            // has no room for a band around one line. `id` is what keeps both
            // inputs' aria-describedby pointed at this message.
            <NoticePanel
              id={errId}
              variant="text"
              tone="danger"
              message={error}
            />
          )}

          {/* Both may fold on a phone: at the largest text preset the busy
              label and cancel are together wider than the panel. */}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              // Outline: no fill to fade, so it keeps the opacity treatment
              // while its filled neighbour moves to the recess (#1803).
              className={`rounded-md border border-lumen-border px-3 py-1.5 text-sm text-lumen-text hover:bg-lumen-hover disabled:opacity-40 ${WRAP_BTN_TAP} ${FOCUS_RING}`}
            >
              {labels.cancel}
            </button>
            {/* Spinner + label swap (#1804). `aria-busy` alone told a screen
                reader the write was running and told everyone else nothing —
                the button just went pale, which is what an unusable button
                looks like here too. The fill stays as it was; only the cue
                is new. */}
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className={`inline-flex items-center gap-1.5 rounded-md bg-lumen-accent px-3 py-1.5 text-sm text-lumen-on-accent hover:opacity-90 ${WRAP_BTN_TAP} ${FOCUS_RING_ON_ACCENT} ${DISABLED_FILLED_BTN}`}
            >
              {busy && (
                <LoaderCircle aria-hidden className={`h-3.5 w-3.5 ${BUSY_SPINNER}`} />
              )}
              {busy ? labels.busy : labels.submit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

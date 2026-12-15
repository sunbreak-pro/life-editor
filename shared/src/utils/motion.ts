/**
 * Whether a JS-driven motion may run, read the way tokens.css decides whether
 * animations run: the app's `data-reduce-motion` on <html> first ("reduce"
 * never, "off" always), and with no attribute ("system") the OS setting. CSS
 * alone cannot answer this for motion that JS starts or waits on (the right
 * panel's exit #2997, the timechart's slide #3118).
 *
 * No `matchMedia` (jsdom) counts as no motion, so whatever waits on it stays
 * synchronous wherever nothing could have been seen to move anyway.
 */
export function motionAllowed(): boolean {
  if (typeof document === "undefined") return false;
  const setting = document.documentElement.getAttribute("data-reduce-motion");
  if (setting === "reduce") return false;
  if (setting === "off") return true;
  if (typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

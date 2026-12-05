/**
 * WebKit does not always focus a button activated by pointer or touch.
 * Give the drawer's focus scope a real opener before it moves focus inside.
 */
export function focusModalOpener(opener: HTMLElement) {
  if (opener.ownerDocument.activeElement !== opener) {
    opener.focus({ preventScroll: true });
  }
}

/**
 * Blur any active form control so mobile software keyboards dismiss
 * immediately when tapping Save/Add actions.
 */
export function dismissKeyboard(): void {
  if (typeof document === "undefined") return;
  const active = document.activeElement;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement
  ) {
    active.blur();
  }
}

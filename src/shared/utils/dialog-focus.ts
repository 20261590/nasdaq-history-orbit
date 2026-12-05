/** Keep Tab navigation in the open native dialog; Escape remains browser-owned. */
export function loopDialogFocus(event: KeyboardEvent): void {
  const dialog = event.currentTarget
  if (event.key !== 'Tab' || !(dialog instanceof HTMLDialogElement)) return
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], summary, [tabindex]',
  )).filter(element => element.tabIndex >= 0 && !element.matches(':disabled')
    && element.checkVisibility({ visibilityProperty: true }))
  const first = controls[0]
  const last = controls.at(-1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

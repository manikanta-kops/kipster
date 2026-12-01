/** Height of the native title bar area that every screen leaves draggable. */
const titleBar = 44

const controls = [
  ...['a', 'button', 'input', 'select', 'textarea', 'label', 'summary'],
  ...['[contenteditable]:not([contenteditable="false"])'],
  ...['[tabindex]:not([tabindex="-1"])'],
  ...['button', 'link', 'menuitem', 'tab', 'radio', 'option', 'slider'].map(
    (role) => `[role="${role}"]`,
  ),
].join(',')

/**
 * The overlay title bar has no native drag area, so the page moves the window:
 * from the top of any screen and from headers marked `data-window-drag`.
 */
export function dragWindowFromTop(drag: () => void, zoom: () => void) {
  const draggable = (event: MouseEvent) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return false
    if (event.target.closest(controls)) return false
    return (
      event.clientY < titleBar ||
      Boolean(
        event.target
          .closest('[data-window-drag], [role="menu"], [role="dialog"]')
          ?.hasAttribute('data-window-drag'),
      )
    )
  }
  let pressed = { x: 0, y: 0 }
  document.addEventListener('mousedown', (event) => {
    if (!draggable(event)) return
    pressed = { x: event.clientX, y: event.clientY }
    if (event.detail !== 1) return
    event.preventDefault()
    drag()
  })
  // The native drag keeps the first mouse-up, so no double-click event arrives.
  document.addEventListener('mouseup', (event) => {
    if (
      event.detail === 2 &&
      event.clientX === pressed.x &&
      event.clientY === pressed.y &&
      draggable(event)
    )
      zoom()
  })
}

// The Mac and Windows app (apps/desktop) runs this same web app in its own window.

/**
 * True inside the desktop app. It shows kuteos.com itself and marks the page with
 * `__KUTEOS_DESKTOP__` (apps/desktop/src-tauri/src/main.rs); older installs held a copy
 * of the site, where Tauri's own `__TAURI_INTERNALS__` tells.
 */
export const isDesktop =
  typeof window !== 'undefined' && ('__KUTEOS_DESKTOP__' in window || '__TAURI_INTERNALS__' in window)

/** Sent by the desktop app when its shortcut, or "New dump" in its tray menu, is used. */
export const CAPTURE_EVENT = 'kuteos:capture'

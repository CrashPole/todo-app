// The Mac and Windows app (apps/desktop) runs this same web app in its own window.

/** True inside the desktop app. */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Sent by the desktop app when its shortcut, or "New dump" in its tray menu, is used. */
export const CAPTURE_EVENT = 'kuteos:capture'

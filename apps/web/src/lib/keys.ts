// Keyboard shortcuts are written the way this device writes them: ⌘ on a Mac, Ctrl elsewhere.

/** True on Apple devices, where shortcuts use ⌘ rather than Ctrl. */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** The search shortcut as shown on the device: "⌘K" on a Mac, "Ctrl K" elsewhere. */
export const searchShortcut = (mac: boolean = isMac): string => (mac ? '⌘K' : 'Ctrl K')

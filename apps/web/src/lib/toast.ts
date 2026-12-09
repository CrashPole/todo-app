// Short messages at the bottom of the screen, some with an "Undo".
import { useSyncExternalStore } from 'react'

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function showToast(text: string, action?: Toast['action'], ms = 5000): void {
  const toast: Toast = { id: nextId++, text, action }
  // One at a time keeps the screen calm.
  toasts = [toast]
  emit()
  setTimeout(() => dismissToast(toast.id), ms)
}

export function dismissToast(id: number): void {
  if (!toasts.some((t) => t.id === id)) return
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => toasts,
  )
}

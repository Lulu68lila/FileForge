import { create } from 'zustand'

export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface Toast {
  id: number
  tone: ToastTone
  title: string
  description?: string
  action?: { label: string; run: () => void }
  duration: number
}

interface ToastState {
  toasts: Toast[]
  push(toast: Omit<Toast, 'id' | 'duration'> & { duration?: number }): number
  dismiss(id: number): void
}

let nextId = 1

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push(toast) {
    const id = nextId++
    const duration = toast.duration ?? (toast.tone === 'error' ? 8000 : 4500)
    set({ toasts: [...get().toasts.slice(-3), { ...toast, id, duration }] })
    return id
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  }
}))

export const toast = {
  info: (title: string, description?: string) => useToasts.getState().push({ tone: 'info', title, description }),
  success: (title: string, description?: string) => useToasts.getState().push({ tone: 'success', title, description }),
  warning: (title: string, description?: string) => useToasts.getState().push({ tone: 'warning', title, description }),
  error: (title: string, description?: string) => useToasts.getState().push({ tone: 'error', title, description })
}

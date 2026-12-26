import { useSyncExternalStore } from 'react'

/** Photo upload progress shown in the middle of the screen: a ring while uploading, then a green check. */
export type UploadState = { phase: 'idle' | 'uploading' | 'done'; total: number; done: number; frac: number }

let state: UploadState = { phase: 'idle', total: 0, done: 0, frac: 0 }
const listeners = new Set<() => void>()
let hideTimer: ReturnType<typeof setTimeout> | undefined

function set(next: UploadState) {
  state = next
  listeners.forEach(l => l())
}

export const uploadProgress = {
  start(total: number) {
    clearTimeout(hideTimer)
    set({ phase: 'uploading', total, done: 0, frac: 0 })
  },
  /** frac: how much of the current photo has been sent, 0..1. */
  step(done: number, frac: number) {
    set({ ...state, done, frac })
  },
  finish(ok: boolean) {
    if (!ok) return set({ phase: 'idle', total: 0, done: 0, frac: 0 })
    set({ ...state, phase: 'done', done: state.total, frac: 0 })
    hideTimer = setTimeout(() => set({ phase: 'idle', total: 0, done: 0, frac: 0 }), 1600)
  },
}

export function useUploadProgress(): UploadState {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => state)
}

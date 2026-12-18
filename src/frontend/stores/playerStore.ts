import { create } from 'zustand'

interface PlayerAPI {
  play: () => void
  pause: () => void
  seekTo: (time: number) => void
  setVolume: (v: number) => void
  setMuted: (m: boolean) => void
  setPlaybackRate: (r: number) => void
}

interface PlayerState {
  currentTime: number
  duration: number
  isPlaying: boolean
  volume: number
  muted: boolean
  playbackRate: number
  _api: PlayerAPI | null

  registerAPI: (api: PlayerAPI) => void
  unregisterAPI: () => void

  // Called by Video.js event handlers to sync state
  syncTime: (t: number) => void
  syncDuration: (d: number) => void
  syncPlaying: (p: boolean) => void
  syncVolume: (v: number) => void
  syncMuted: (m: boolean) => void

  // Commands called by UI / keyboard shortcuts
  play: () => void
  pause: () => void
  togglePlay: () => void
  seekTo: (time: number) => void
  nextFrame: (fps: number) => void
  prevFrame: (fps: number) => void
  seekBy: (delta: number) => void
  seekToStart: () => void
  seekToEnd: () => void
  setVolume: (v: number) => void
  setMuted: (m: boolean) => void
  toggleMute: () => void
  setPlaybackRate: (r: number) => void

  reset: () => void
}

const VOLUME_KEY = 'pcs_volume'
const MUTED_KEY = 'pcs_muted'

function loadVolume(): number {
  try { return Math.max(0, Math.min(1, Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? '1') || 1)) }
  catch { return 1 }
}
function loadMuted(): boolean {
  try { return localStorage.getItem(MUTED_KEY) === 'true' }
  catch { return false }
}
function saveVolume(v: number): void {
  try { localStorage.setItem(VOLUME_KEY, String(v)) } catch { /* ignore */ }
}
function saveMuted(m: boolean): void {
  try { localStorage.setItem(MUTED_KEY, String(m)) } catch { /* ignore */ }
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  volume: loadVolume(),
  muted: loadMuted(),
  playbackRate: 1,
  _api: null,

  registerAPI: (api) => set({ _api: api }),
  unregisterAPI: () => set({ _api: null }),

  syncTime: (t) => set({ currentTime: t }),
  syncDuration: (d) => set({ duration: d }),
  syncPlaying: (p) => set({ isPlaying: p }),
  syncVolume: (v) => set({ volume: v }),
  syncMuted: (m) => set({ muted: m }),

  play: () => get()._api?.play(),
  pause: () => get()._api?.pause(),
  togglePlay: () => {
    const { isPlaying, _api } = get()
    if (isPlaying) _api?.pause()
    else _api?.play()
  },
  seekTo: (time) => get()._api?.seekTo(time),
  nextFrame: (fps) => {
    const { currentTime, _api, duration } = get()
    _api?.seekTo(Math.min(currentTime + 1 / fps, duration))
  },
  prevFrame: (fps) => {
    const { currentTime, _api } = get()
    _api?.seekTo(Math.max(currentTime - 1 / fps, 0))
  },
  seekBy: (delta) => {
    const { currentTime, _api, duration } = get()
    _api?.seekTo(Math.min(Math.max(currentTime + delta, 0), duration))
  },
  seekToStart: () => get()._api?.seekTo(0),
  seekToEnd: () => {
    const { _api, duration } = get()
    _api?.seekTo(duration)
  },
  setVolume: (v) => {
    const clamped = Math.max(0, Math.min(1, v))
    saveVolume(clamped)
    set({ volume: clamped })
    get()._api?.setVolume(clamped)
    // Dragging the volume slider while muted → auto-unmute
    if (clamped > 0 && get().muted) get().setMuted(false)
  },
  setMuted: (m) => {
    saveMuted(m)
    set({ muted: m })
    get()._api?.setMuted(m)
  },
  toggleMute: () => get().setMuted(!get().muted),
  setPlaybackRate: (r) => {
    set({ playbackRate: r })
    get()._api?.setPlaybackRate(r)
  },

  // Preserve volume and muted across file changes — only reset playback state
  reset: () =>
    set({ currentTime: 0, duration: 0, isPlaying: false, playbackRate: 1, _api: null }),
}))

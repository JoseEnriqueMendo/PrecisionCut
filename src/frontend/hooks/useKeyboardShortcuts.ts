import { useEffect, useRef } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { useVideoStore } from '../stores/videoStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useSettingsStore } from '../stores/settingsStore'
import { takeSnapshot } from '../lib/snapshot'

function isTypingTarget(el: HTMLElement): boolean {
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  )
}

export function useKeyboardShortcuts() {
  const togglePlay      = usePlayerStore((s) => s.togglePlay)
  const pause           = usePlayerStore((s) => s.pause)
  const nextFrame       = usePlayerStore((s) => s.nextFrame)
  const prevFrame       = usePlayerStore((s) => s.prevFrame)
  const seekBy          = usePlayerStore((s) => s.seekBy)
  const seekToStart     = usePlayerStore((s) => s.seekToStart)
  const seekToEnd       = usePlayerStore((s) => s.seekToEnd)
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate)

  const handleI        = useSegmentStore((s) => s.handleI)
  const handleO        = useSegmentStore((s) => s.handleO)
  const removeAtTime   = useSegmentStore((s) => s.removeAtTime)
  const removeSelected = useSegmentStore((s) => s.removeSelected)
  const undo           = useSegmentStore((s) => s.undo)
  const redo           = useSegmentStore((s) => s.redo)
  const splitAtTime    = useSegmentStore((s) => s.splitAtTime)
  const selectSegment  = useSegmentStore((s) => s.selectSegment)
  const clearDraft     = useSegmentStore((s) => s.clearDraft)

  const fps = useVideoStore((s) => s.file?.metadata?.fps ?? 30)
  const fpsRef = useRef(fps)
  useEffect(() => { fpsRef.current = fps }, [fps])

  const seekStep      = useSettingsStore((s) => s.seekStep)
  const seekStepLarge = useSettingsStore((s) => s.seekStepLarge)
  const seekStepRef      = useRef(seekStep)
  const seekStepLargeRef = useRef(seekStepLarge)
  useEffect(() => { seekStepRef.current = seekStep },           [seekStep])
  useEffect(() => { seekStepLargeRef.current = seekStepLarge }, [seekStepLarge])

  const keyIn  = useSettingsStore((s) => s.keyIn)
  const keyOut = useSettingsStore((s) => s.keyOut)
  const keyInRef  = useRef(keyIn)
  const keyOutRef = useRef(keyOut)
  useEffect(() => { keyInRef.current = keyIn.toLowerCase() },   [keyIn])
  useEffect(() => { keyOutRef.current = keyOut.toLowerCase() }, [keyOut])

  useEffect(() => {
    const onPlayback = (e: KeyboardEvent): boolean => {
      switch (e.key) {
        case ' ':          e.preventDefault(); togglePlay();                                                              return true
        case ',':          e.preventDefault(); prevFrame(fpsRef.current);                                                 return true
        case '.':          e.preventDefault(); nextFrame(fpsRef.current);                                                 return true
        case 'ArrowLeft':  e.preventDefault(); seekBy(e.shiftKey ? -seekStepLargeRef.current : -seekStepRef.current);    return true
        case 'ArrowRight': e.preventDefault(); seekBy(e.shiftKey ?  seekStepLargeRef.current :  seekStepRef.current);    return true
        case 'Home':       e.preventDefault(); seekToStart();                                                             return true
        case 'End':        e.preventDefault(); seekToEnd();                                                               return true
        case 'j': case 'J': e.preventDefault(); setPlaybackRate(0.5); return true
        case 'k': case 'K': e.preventDefault(); pause();              return true
        case 'l': case 'L': e.preventDefault(); setPlaybackRate(2);   return true
        case 's': case 'S':
          if (keyInRef.current === 's' || keyOutRef.current === 's') return false // user rebound I/O to S
          e.preventDefault(); void takeSnapshot(); return true
        default: return false
      }
    }

    const onEditing = (e: KeyboardEvent): boolean => {
      const key = e.key.toLowerCase()
      if (key === keyInRef.current) {
        e.preventDefault()
        handleI(usePlayerStore.getState().currentTime)
        return true
      }
      if (key === keyOutRef.current) {
        e.preventDefault()
        handleO(usePlayerStore.getState().currentTime)
        return true
      }

      switch (e.key) {
        case 'Delete': case 'Backspace': {
          e.preventDefault()
          const t = usePlayerStore.getState().currentTime
          removeAtTime(t)
          // fallback: delete selected if nothing at playhead
          removeSelected()
          return true
        }

        case 'x': case 'X': {
          e.preventDefault()
          const { selectedId, segments } = useSegmentStore.getState()
          if (!selectedId) return true
          const seg = segments.find((s) => s.id === selectedId)
          const t   = usePlayerStore.getState().currentTime
          if (seg && t > seg.start && t < seg.end) splitAtTime(selectedId, t, fpsRef.current)
          return true
        }

        case 'Escape': {
          e.preventDefault()
          clearDraft()
          selectSegment(null)
          return true
        }

        default: return false
      }
    }

    const onCtrl = (e: KeyboardEvent): boolean => {
      switch (e.key.toLowerCase()) {
        case 'z': e.preventDefault(); if (e.shiftKey) redo(); else undo(); return true
        case 'y': e.preventDefault(); redo();                               return true
        default: return false
      }
    }

    const handler = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target as HTMLElement)) return
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl) { onCtrl(e); return }
      onPlayback(e) || onEditing(e)
    }

    globalThis.addEventListener('keydown', handler)
    return () => globalThis.removeEventListener('keydown', handler)
  }, [
    togglePlay, pause, nextFrame, prevFrame, seekBy, seekToStart, seekToEnd, setPlaybackRate,
    handleI, handleO, removeAtTime, removeSelected, undo, redo, splitAtTime, selectSegment, clearDraft,
  ])
}

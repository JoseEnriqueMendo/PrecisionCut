import { useEffect, useRef, useState } from 'react'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import { useVideoStore } from '../stores/videoStore'
import { usePlayerStore } from '../stores/playerStore'
import { api } from '../services/api'
import { useT } from '../i18n'

// Always load video files via file:// — same approach as LosslessCut.
// In dev, webSecurity is disabled so file:// works from http://localhost too.
// This lets PlatformHEVCDecoderSupport (Media Foundation) kick in natively
// instead of falling back to proxy transcoding.
function toSourceUrl(p: string): string {
  return `file:///${p.replace(/\\/g, '/')}`
}

// Codecs Chromium can decode directly via file://. Anything else (AC3, EAC3,
// DTS, TrueHD — common in anime/movie remuxes) decodes video but plays silently,
// with no 'error' event to catch — so we must check this proactively from probe data.
const SAFE_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac'])


// Called when native playback fails — starts proxy transcoding as fallback.
async function startProxy(filePath: string): Promise<void> {
  useVideoStore.setState({ isGeneratingProxy: true })
  try {
    const r = await api.generateProxy(filePath)
    if (r.cached && r.proxy_path) {
      useVideoStore.getState().setProxyReady(r.proxy_path)
    } else if (r.task_id) {
      useVideoStore.getState().setProxyTask(r.task_id)
    }
  } catch (e) {
    console.error('[VideoPlayer] proxy request failed:', e)
    useVideoStore.setState({ isGeneratingProxy: false })
  }
}

export function VideoPlayer() {
  const t = useT()
  const containerRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<ReturnType<typeof videojs> | null>(null)
  const [hasError, setHasError] = useState(false)
  const [proxyConfirmPending, setProxyConfirmPending] = useState(false)
  // Audio-only incompatibility: video plays fine, just silently — non-blocking, unlike hasError.
  const [audioIncompatible, setAudioIncompatible] = useState(false)

  // Ref mirror of hasError — lets the source effect read the current value
  // without adding hasError to its deps (which caused double-fire in StrictMode).
  const hasErrorRef = useRef(false)
  useEffect(() => { hasErrorRef.current = hasError }, [hasError])

  // Track previous proxyPath so we know when the source actually changed.
  const prevProxyRef = useRef<string | null>(null)
  // Prevent requesting proxy more than once per file.
  const proxyRequestedRef = useRef(false)
  // Set when the proxy was requested purely to fix audio (video already plays fine) —
  // tells the proxy-ready effect to swap source even though hasErrorRef is false.
  const audioFixRequestedRef = useRef(false)

  const file = useVideoStore((s) => s.file)
  const isGeneratingProxy = useVideoStore((s) => s.isGeneratingProxy)
  const proxyProgress = useVideoStore((s) => s.proxyProgress)

  const registerAPI = usePlayerStore((s) => s.registerAPI)
  const unregisterAPI = usePlayerStore((s) => s.unregisterAPI)
  const syncTime = usePlayerStore((s) => s.syncTime)
  const syncDuration = usePlayerStore((s) => s.syncDuration)
  const syncPlaying = usePlayerStore((s) => s.syncPlaying)
  const syncVolume = usePlayerStore((s) => s.syncVolume)
  const syncMuted = usePlayerStore((s) => s.syncMuted)
  const reset = usePlayerStore((s) => s.reset)

  // Initialize Video.js once — keep stable refs so the [] dep is safe
  const syncRefs = useRef({ syncTime, syncDuration, syncPlaying, syncVolume, syncMuted, registerAPI, unregisterAPI, reset })
  useEffect(() => {
    syncRefs.current = { syncTime, syncDuration, syncPlaying, syncVolume, syncMuted, registerAPI, unregisterAPI, reset }
  })

  useEffect(() => {
    if (!containerRef.current) return
    const { registerAPI } = syncRefs.current

    const videoEl = document.createElement('video')
    videoEl.className = 'video-js'
    containerRef.current.appendChild(videoEl)

    const player = videojs(videoEl, {
      controls: false,
      autoplay: false,
      preload: 'auto',
      fill: true,
      responsive: false,
    })

    playerRef.current = player

    const bigPlayBtn = player.getChild('BigPlayButton')
    bigPlayBtn?.hide()

    player.on('timeupdate', () => syncRefs.current.syncTime(player.currentTime() ?? 0))
    player.on('durationchange', () => syncRefs.current.syncDuration(player.duration() ?? 0))
    player.on('play', () => syncRefs.current.syncPlaying(true))
    player.on('pause', () => syncRefs.current.syncPlaying(false))
    player.on('ended', () => syncRefs.current.syncPlaying(false))
    player.on('volumechange', () => {
      syncRefs.current.syncVolume(player.volume() ?? 1)
      syncRefs.current.syncMuted(player.muted() ?? false)
    })
    player.on('error', () => {
      hasErrorRef.current = true
      setHasError(true)
      // Ask user before starting the (potentially long) proxy transcoding.
      if (!proxyRequestedRef.current) {
        setProxyConfirmPending(true)
      }
    })

    const { volume: storedVol, muted: storedMuted } = usePlayerStore.getState()
    player.volume(storedVol)
    player.muted(storedMuted)

    registerAPI({
      play: () => { player.play()?.catch(() => {}) },
      pause: () => { player.pause() },
      seekTo: (t) => { player.currentTime(t) },
      setVolume: (v) => { player.volume(v) },
      setMuted: (m) => { player.muted(m) },
      setPlaybackRate: (r) => { player.playbackRate(r) },
    })

    return () => {
      const { unregisterAPI, reset } = syncRefs.current
      unregisterAPI()
      reset()
      player.dispose()
      playerRef.current = null
      // Reset so the source effect re-loads after StrictMode remount or real remount.
      prevProxyRef.current = null
      proxyRequestedRef.current = false
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Load source when the proxy path changes.
  // hasError is intentionally NOT in deps — reading it via ref avoids a
  // double-fire in React StrictMode that prevented player.src() from running.
  useEffect(() => {
    const player = playerRef.current
    if (!player || !file?.proxyReady || !file.proxyPath) return

    const pathChanged = file.proxyPath !== prevProxyRef.current
    if (!pathChanged) return

    // Proxy became ready while original plays fine — silent, don't interrupt.
    // Exception: an audio-only fix was explicitly requested, so we DO want to swap.
    if (file.proxyPath !== file.path && !hasErrorRef.current && !audioFixRequestedRef.current) {
      prevProxyRef.current = file.proxyPath
      return
    }

    // New/original file → reset proxy guard and any pending confirmation.
    if (file.proxyPath === file.path) {
      proxyRequestedRef.current = false
      setProxyConfirmPending(false)
      setAudioIncompatible(false)
    }

    prevProxyRef.current = file.proxyPath
    hasErrorRef.current = false
    setHasError(false)
    setAudioIncompatible(false)
    audioFixRequestedRef.current = false
    // Always declare video/mp4 so video.js passes the canPlayType check.
    // For file:// URLs Chromium does real content-sniffing regardless of declared type,
    // so MKV/HEVC still gets a genuine decode attempt via PlatformHEVCDecoderSupport.
    player.src({ src: toSourceUrl(file.proxyPath), type: 'video/mp4' })
  }, [file?.proxyReady, file?.proxyPath]) // eslint-disable-line react-hooks/exhaustive-deps

  // Probe finishes after native playback already started — if the audio codec
  // isn't browser-safe, the video plays silently with no 'error' to catch it.
  // Unlike a video decode error, this doesn't block the preview — just flags it.
  useEffect(() => {
    const codec = file?.metadata?.audio_codec
    if (!file || !codec || codec === 'none') return
    if (file.proxyPath !== file.path) return // already on a transcoded proxy
    if (proxyRequestedRef.current || hasErrorRef.current) return
    setAudioIncompatible(!SAFE_AUDIO_CODECS.has(codec))
  }, [file?.metadata?.audio_codec, file?.path, file?.proxyPath])

  const proxyReady = !!file?.proxyReady
  const showPlayer = proxyReady && !hasError

  return (
    <div className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden">
      {/* Video.js host — hidden while errored or proxy not ready */}
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{ display: showPlayer ? 'block' : 'none' }}
      />

      {/* Loading — file set but proxy not yet ready */}
      {!proxyReady && file && !hasError && (
        <p className="text-sm text-muted-foreground z-10">{t('player.loading')}</p>
      )}

      {/* Confirmation modal — ask before starting long proxy transcode */}
      {hasError && file && proxyConfirmPending && !isGeneratingProxy && (
        <div className="z-20 bg-background/95 border border-border rounded-lg shadow-xl p-6 max-w-sm mx-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-foreground">{t('player.unsupported')}</p>
            <p className="text-xs text-muted-foreground">
              {t('player.unsupportedBody')}
            </p>
          </div>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => {
                setProxyConfirmPending(false)
              }}
              className="px-3 py-1.5 text-xs rounded border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button
              onClick={() => {
                const { file: f } = useVideoStore.getState()
                if (f?.path) {
                  proxyRequestedRef.current = true
                  setProxyConfirmPending(false)
                  startProxy(f.path)
                }
              }}
              className="px-3 py-1.5 text-xs rounded bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              {t('player.generatePreview')}
            </button>
          </div>
        </div>
      )}

      {/* Proxy generating — progress */}
      {hasError && file && !proxyConfirmPending && isGeneratingProxy && (
        <div className="flex flex-col items-center gap-2 z-10 text-center">
          <p className="text-sm text-muted-foreground">{t('player.generatingPreview')}</p>
          <p className="text-xs text-muted-foreground/60">{Math.round(proxyProgress)}%</p>
        </div>
      )}

      {/* Error — user cancelled or proxy failed */}
      {hasError && file && !proxyConfirmPending && !isGeneratingProxy && (
        <p className="text-sm text-destructive/80 z-10">{t('player.noSource')}</p>
      )}

      {/* Audio-only incompatibility — non-blocking, video keeps playing */}
      {audioIncompatible && showPlayer && (
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2 bg-background/90 border border-border rounded-lg px-3 py-2 text-xs">
          {isGeneratingProxy ? (
            <span className="text-muted-foreground">{t('player.generatingAudio', { n: Math.round(proxyProgress) })}</span>
          ) : (
            <>
              <span className="text-amber-400">{t('player.audioIncompatible')}</span>
              <button
                onClick={() => {
                  const { file: f } = useVideoStore.getState()
                  if (f?.path) {
                    proxyRequestedRef.current = true
                    audioFixRequestedRef.current = true
                    startProxy(f.path)
                  }
                }}
                className="text-foreground underline hover:no-underline"
              >
                {t('player.convert')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

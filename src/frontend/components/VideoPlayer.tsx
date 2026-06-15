import { useEffect, useRef } from 'react'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import { useVideoStore } from '../stores/videoStore'
import { usePlayerStore } from '../stores/playerStore'

function toFileUrl(p: string): string {
  return 'file:///' + p.replace(/\\/g, '/')
}

export function VideoPlayer() {
  const containerRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<ReturnType<typeof videojs> | null>(null)

  const file = useVideoStore((s) => s.file)

  const registerAPI = usePlayerStore((s) => s.registerAPI)
  const unregisterAPI = usePlayerStore((s) => s.unregisterAPI)
  const syncTime = usePlayerStore((s) => s.syncTime)
  const syncDuration = usePlayerStore((s) => s.syncDuration)
  const syncPlaying = usePlayerStore((s) => s.syncPlaying)
  const syncVolume = usePlayerStore((s) => s.syncVolume)
  const reset = usePlayerStore((s) => s.reset)

  // Initialize Video.js once — keep stable refs so the [] dep is safe
  const syncRefs = useRef({ syncTime, syncDuration, syncPlaying, syncVolume, registerAPI, unregisterAPI, reset })
  useEffect(() => {
    syncRefs.current = { syncTime, syncDuration, syncPlaying, syncVolume, registerAPI, unregisterAPI, reset }
  })

  useEffect(() => {
    if (!containerRef.current) return
    const { syncTime, syncDuration, syncPlaying, syncVolume, registerAPI, unregisterAPI, reset } = syncRefs.current

    const videoEl = document.createElement('video')
    videoEl.className = 'video-js'
    containerRef.current.appendChild(videoEl)

    const player = videojs(videoEl, {
      controls: false,
      autoplay: false,
      preload: 'auto',
      fill: true,          // fills the flex container while maintaining aspect ratio
      responsive: false,
    })

    playerRef.current = player

    // Remove the default big play button — we use custom transport controls
    const bigPlayBtn = player.getChild('BigPlayButton')
    bigPlayBtn?.hide()

    player.on('timeupdate', () => syncTime(player.currentTime() ?? 0))
    player.on('durationchange', () => syncDuration(player.duration() ?? 0))
    player.on('play', () => syncPlaying(true))
    player.on('pause', () => syncPlaying(false))
    player.on('ended', () => syncPlaying(false))
    player.on('volumechange', () => syncVolume(player.volume() ?? 1))

    registerAPI({
      play: () => { player.play()?.catch(() => {}) },
      pause: () => { player.pause() },
      seekTo: (t) => { player.currentTime(t) },
      setVolume: (v) => { player.volume(v) },
      setPlaybackRate: (r) => { player.playbackRate(r) },
    })

    return () => {
      const { unregisterAPI, reset } = syncRefs.current
      unregisterAPI()
      reset()
      player.dispose()
      playerRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Load source when proxy becomes ready
  useEffect(() => {
    const player = playerRef.current
    if (!player || !file?.proxyReady || !file.proxyPath) return
    player.src({ src: toFileUrl(file.proxyPath), type: 'video/mp4' })
  }, [file?.proxyReady, file?.proxyPath])

  const proxyReady = !!file?.proxyReady

  return (
    <div className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden">
      {/* Video.js host — hidden while proxy is not yet ready */}
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{ display: proxyReady ? 'block' : 'none' }}
      />

      {/* Loading — file set but player not ready yet */}
      {!proxyReady && file && (
        <p className="text-sm text-muted-foreground z-10">Loading video…</p>
      )}
    </div>
  )
}

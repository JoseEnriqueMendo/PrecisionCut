import { useVideoStore } from '../stores/videoStore'
import { useT } from '../i18n'

function formatDuration(secs: number): string {
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`
}

function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  return `${(bytes / 1e3).toFixed(0)} KB`
}

export function VideoInfoPanel() {
  const file = useVideoStore((s) => s.file)
  const t = useT()

  if (!file) return null

  const meta = file.metadata

  return (
    <div className="flex flex-col overflow-y-auto min-h-0">
      <div className="px-3 py-3 space-y-3">
        {/* File name */}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-1">
            {t('info.file')}
          </p>
          <p className="text-xs font-medium text-foreground break-all leading-relaxed" title={file.path}>
            {file.name}
          </p>
        </div>

        {/* Metadata */}
        {meta && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
              {t('info.properties')}
            </p>
            <dl className="space-y-1">
              <InfoRow label={t('info.codec')} value={meta.video_codec.toUpperCase()} />
              <InfoRow label={t('info.resolution')} value={`${meta.width}×${meta.height}`} />
              <InfoRow label="FPS"        value={`${meta.fps.toFixed(3)}`} />
              <InfoRow label={t('info.duration')} value={formatDuration(meta.duration)} />
              <InfoRow label={t('info.size')} value={formatSize(meta.size)} />
              <InfoRow label={t('info.bitrate')} value={`${(meta.bit_rate / 1e6).toFixed(1)} Mb/s`} />
              {meta.audio_codec && (
                <InfoRow label={t('info.audio')} value={meta.audio_codec.toUpperCase()} />
              )}
            </dl>
          </div>
        )}

        {!meta && (
          <p className="text-[11px] text-muted-foreground">{t('info.loading')}</p>
        )}
      </div>
    </div>
  )
}

function InfoRow({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-[11px] text-muted-foreground flex-shrink-0">{label}</dt>
      <dd className="text-[11px] text-foreground font-mono truncate text-right" title={value}>{value}</dd>
    </div>
  )
}

import { useState, useCallback, useEffect } from 'react'
import { X, FolderOpen, FolderInput, Download, Upload, Trash2, Cpu, Camera, Scissors, Combine, RotateCcw } from 'lucide-react'
import { useSettingsStore } from '../stores/settingsStore'
import { useProjectStore } from '../stores/projectStore'
import { useVideoStore } from '../stores/videoStore'
import { useProject } from '../hooks/useProject'
import { useToastStore } from '../stores/toastStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useTimelineStore } from '../stores/timelineStore'
import { useJobStore } from '../stores/jobStore'
import { useT, type Lang } from '../i18n'

interface Props {
  open: boolean
  onClose: () => void
}

export function SettingsDialog({ open, onClose }: Readonly<Props>) {
  const seekStep        = useSettingsStore((s) => s.seekStep)
  const seekStepLarge   = useSettingsStore((s) => s.seekStepLarge)
  const showWaveform    = useSettingsStore((s) => s.showWaveform)
  const autoFitTimeline = useSettingsStore((s) => s.autoFitTimeline)
  const keyIn           = useSettingsStore((s) => s.keyIn)
  const keyOut          = useSettingsStore((s) => s.keyOut)
  const setSeekStep        = useSettingsStore((s) => s.setSeekStep)
  const setSeekStepLarge   = useSettingsStore((s) => s.setSeekStepLarge)
  const setShowWaveform    = useSettingsStore((s) => s.setShowWaveform)
  const setAutoFitTimeline = useSettingsStore((s) => s.setAutoFitTimeline)
  const setKeyIn           = useSettingsStore((s) => s.setKeyIn)
  const setKeyOut          = useSettingsStore((s) => s.setKeyOut)

  const projectStorageFolder    = useSettingsStore((s) => s.projectStorageFolder)
  const setProjectStorageFolder = useSettingsStore((s) => s.setProjectStorageFolder)
  const cutOutputFolder         = useSettingsStore((s) => s.cutOutputFolder)
  const setCutOutputFolder      = useSettingsStore((s) => s.setCutOutputFolder)
  const mergeOutputFolder       = useSettingsStore((s) => s.mergeOutputFolder)
  const setMergeOutputFolder    = useSettingsStore((s) => s.setMergeOutputFolder)
  const snapshotFolder          = useSettingsStore((s) => s.snapshotFolder)
  const setSnapshotFolder       = useSettingsStore((s) => s.setSnapshotFolder)
  const currentVideoId          = useProjectStore((s) => s.currentVideoId)
  const videoFile               = useVideoStore((s) => s.file)
  const showToast               = useToastStore((s) => s.showToast)
  const language                = useSettingsStore((s) => s.language)
  const setLanguage             = useSettingsStore((s) => s.setLanguage)
  const t = useT()

  const { saveProject, loadProject } = useProject()

  const gpuInfo          = useJobStore((s) => s.gpuInfo)
  const isLoadingGpuInfo = useJobStore((s) => s.isLoadingGpuInfo)

  const [isWorking, setIsWorking] = useState(false)

  const resolvedFolder = projectStorageFolder ?? t('settings.defaultProjects')

  const handleOpenFolder = useCallback(async () => {
    const electron = window.electron
    if (!electron) return
    const folder = projectStorageFolder ?? await electron.getDefaultStorageFolder()
    await electron.createFolder(folder)
    await electron.openFolder(folder)
  }, [projectStorageFolder])

  const handleChangeFolder = useCallback(async () => {
    const electron = window.electron
    if (!electron) return
    const res = await electron.openDirectory()
    if (!res.success || !res.data) return
    setProjectStorageFolder(res.data)
    // Ensure the new folder exists
    await electron.createFolder(res.data)
    showToast(t('settings.storageSet', { path: res.data }), 'success')
  }, [setProjectStorageFolder, showToast, t])

  const handleExport = useCallback(async () => {
    onClose()
    await saveProject()
  }, [onClose, saveProject])

  const handleImport = useCallback(async () => {
    onClose()
    await loadProject()
  }, [onClose, loadProject])

  const handleDeleteSaved = useCallback(async () => {
    const electron = window.electron
    if (!electron || !currentVideoId) {
      showToast(t('settings.noAutosave'), 'info')
      return
    }
    setIsWorking(true)
    try {
      const folder = projectStorageFolder ?? await electron.getDefaultStorageFolder()
      await electron.deleteAutoSaveProject(folder, currentVideoId)
      // Clear segments and timeline as well
      useSegmentStore.getState().reset()
      useTimelineStore.getState().reset()
      showToast(t('settings.autosaveDeleted'), 'success')
    } finally {
      setIsWorking(false)
    }
  }, [currentVideoId, projectStorageFolder, showToast, t])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#1a1a22] border border-border rounded-xl shadow-2xl w-full max-w-3xl mx-4 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h2 className="text-sm font-semibold text-foreground">{t('common.settings')}</h2>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-6 overflow-y-auto">
          {/* General */}
          <Section label={t('settings.general')}>
            <Row label={t('settings.language')} hint={t('settings.languageHint')}>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as Lang)}
                className="bg-[#1a1a22] border border-border rounded pl-2 pr-8 py-1 text-xs text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand"
              >
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
            </Row>
          </Section>

          {/* Hardware / GPU */}
          <Section label={t('settings.hardware')}>
            {isLoadingGpuInfo ? (
              <p className="text-xs text-muted-foreground">{t('settings.detectingGpu')}</p>
            ) : gpuInfo && gpuInfo.type !== 'software' ? (
              <div className="bg-[#111115] border border-border rounded-lg px-3 py-2 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Cpu className="w-3.5 h-3.5 text-brand flex-shrink-0" />
                  <p className="text-xs text-foreground">
                    {t('settings.gpuActive')} <span className="font-medium">{gpuInfo.name}</span>
                  </p>
                </div>
                <p className="text-[10px] text-muted-foreground font-mono">
                  {[
                    gpuInfo.encoder_h264 && `H.264: ${gpuInfo.encoder_h264}`,
                    gpuInfo.encoder_hevc && `HEVC: ${gpuInfo.encoder_hevc}`,
                    gpuInfo.encoder_av1 && `AV1: ${gpuInfo.encoder_av1}`,
                  ].filter(Boolean).join('  ·  ')}
                </p>
                {gpuInfo.all_names && gpuInfo.all_names.length > 1 && (
                  <p className="text-[10px] text-muted-foreground">
                    {t('settings.gpusDetected', { n: gpuInfo.all_names.length, names: gpuInfo.all_names.join(', ') })}
                  </p>
                )}
              </div>
            ) : (
              <div className="bg-[#111115] border border-border rounded-lg px-3 py-2 space-y-1">
                <div className="flex items-center gap-2">
                  <Cpu className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                  <p className="text-xs text-foreground">{t('settings.noGpu')}</p>
                </div>
                {gpuInfo?.all_names && gpuInfo.all_names.length > 0 && (
                  <p className="text-[10px] text-muted-foreground">
                    {t('settings.gpuFound', { names: gpuInfo.all_names.join(', ') })}
                  </p>
                )}
              </div>
            )}
          </Section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Playback */}
          <Section label={t('settings.playback')}>
            <Row label={t('settings.arrowSeek')} hint="← / →">
              <NumInput value={seekStep} onChange={setSeekStep} min={1} max={60} suffix="s" />
            </Row>
            <Row label={t('settings.shiftSeek')} hint="Shift+← / →">
              <NumInput value={seekStepLarge} onChange={setSeekStepLarge} min={5} max={300} suffix="s" />
            </Row>
          </Section>

          {/* Timeline */}
          <Section label={t('settings.timeline')}>
            <Row label={t('settings.showWaveform')} hint={t('settings.waveformHint')}>
              <Toggle checked={showWaveform} onChange={setShowWaveform} />
            </Row>
            <Row label={t('settings.fitOnLoad')} hint={t('settings.fitOnLoadHint')}>
              <Toggle checked={autoFitTimeline} onChange={setAutoFitTimeline} />
            </Row>
            <Row label={t('settings.markIn')} hint={t('settings.shortcut')}>
              <KeyInput value={keyIn} onChange={setKeyIn} />
            </Row>
            <Row label={t('settings.markOut')} hint={t('settings.shortcut')}>
              <KeyInput value={keyOut} onChange={setKeyOut} />
            </Row>
          </Section>
          </div>

          {/* Output folders */}
          <Section label={t('settings.outputFolders')}>
            <FolderRow icon={Scissors} label={t('settings.cutVideos')} kind="cut" value={cutOutputFolder} onChange={setCutOutputFolder} />
            <FolderRow icon={Combine} label={t('settings.mergedVideos')} kind="merge" value={mergeOutputFolder} onChange={setMergeOutputFolder} />
            <FolderRow icon={Camera} label={t('settings.snapshots')} kind="snapshot" value={snapshotFolder} onChange={setSnapshotFolder} />
          </Section>

          {/* Project Storage */}
          <Section label={t('settings.projectStorage')}>
            {/* Current folder path */}
            <div className="bg-[#111115] border border-border rounded-lg px-3 py-2">
              <p className="text-[10px] text-muted-foreground mb-0.5">{t('settings.storageFolder')}</p>
              <p
                className="text-[11px] font-mono text-foreground truncate"
                title={projectStorageFolder ?? undefined}
              >
                {resolvedFolder}
              </p>
            </div>

            {/* Action buttons */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <ActionBtn
                icon={FolderOpen}
                label={t('settings.openFolderBtn')}
                onClick={handleOpenFolder}
                title={t('settings.openFolderTitle')}
              />
              <ActionBtn
                icon={FolderInput}
                label={t('settings.changeFolderBtn')}
                onClick={handleChangeFolder}
                title={t('settings.changeFolderTitle')}
              />
              <ActionBtn
                icon={Download}
                label={t('settings.exportProject')}
                onClick={handleExport}
                disabled={!videoFile}
                title={t('settings.exportProjectTitle')}
              />
              <ActionBtn
                icon={Upload}
                label={t('settings.importProject')}
                onClick={handleImport}
                title={t('settings.importProjectTitle')}
              />
            </div>

            {/* Delete — destructive, full width */}
            <button
              type="button"
              onClick={handleDeleteSaved}
              disabled={!currentVideoId || isWorking}
              title={t('settings.deleteSavedTitle')}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('settings.deleteSaved')}
            </button>
          </Section>
        </div>

        <div className="px-5 py-3 border-t border-border flex-shrink-0">
          <p className="text-[10px] text-muted-foreground">{t('settings.autoSaved')}</p>
        </div>
      </div>
    </div>
  )
}

// ── Sub-components ──────────────────────────────────────────────────────────────

function FolderRow({ icon: Icon, label, kind, value, onChange }: Readonly<{
  icon: React.ElementType
  label: string
  kind: 'cut' | 'merge' | 'snapshot'
  value: string | null
  onChange: (v: string | null) => void
}>) {
  const [defaultPath, setDefaultPath] = useState('')
  const t = useT()
  useEffect(() => { window.electron?.getDefaultFolder(kind).then(setDefaultPath) }, [kind])
  const folder = value ?? defaultPath

  const handleOpen = async () => {
    if (!window.electron || !folder) return
    await window.electron.createFolder(folder)
    await window.electron.openFolder(folder)
  }
  const handleChange = async () => {
    const res = await window.electron?.openDirectory()
    if (res?.success && res.data) onChange(res.data)
  }

  return (
    <div className="flex items-center gap-3 bg-[#111115] border border-border rounded-lg px-3 py-2">
      <Icon className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-[10px] text-muted-foreground mb-0.5">
          {label}{value === null && t('settings.default')}
        </p>
        <p className="text-[11px] font-mono text-foreground truncate" title={folder}>{folder}</p>
      </div>
      <IconBtn icon={FolderOpen} title={t('settings.openExplorer')} onClick={handleOpen} />
      <IconBtn icon={FolderInput} title={t('settings.changeFolder')} onClick={handleChange} />
      {value !== null && <IconBtn icon={RotateCcw} title={t('settings.resetDefault')} onClick={() => onChange(null)} />}
    </div>
  )
}

function IconBtn({ icon: Icon, title, onClick }: Readonly<{ icon: React.ElementType; title: string; onClick: () => void }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="w-7 h-7 flex-shrink-0 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  )
}

function Section({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-3">
        {label}
      </p>
      <div className="space-y-2">{children}</div>
    </div>
  )
}

function Row({ label, hint, children }: Readonly<{ label: string; hint: string; children: React.ReactNode }>) {
  return (
    <div className="flex items-center justify-between gap-4 bg-[#111115] border border-border rounded-lg px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-xs text-foreground">{label}</p>
        <p className="text-[10px] text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  )
}

function KeyInput({ value, onChange }: Readonly<{
  value: string
  onChange: (v: string) => void
}>) {
  const t = useT()
  return (
    <input
      type="text"
      value={value.toUpperCase()}
      readOnly
      onKeyDown={(e) => {
        e.preventDefault()
        if (e.key.length === 1) onChange(e.key.toLowerCase())
      }}
      title={t('settings.rebind')}
      className="w-10 bg-[#111115] border border-border rounded px-2 py-1 text-xs font-mono text-foreground text-center cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand"
    />
  )
}

function NumInput({ value, onChange, min, max, suffix }: Readonly<{
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  suffix: string
}>) {
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (!Number.isNaN(v) && v >= min && v <= max) onChange(v)
        }}
        className="w-16 bg-[#111115] border border-border rounded px-2 py-1 text-xs font-mono text-foreground text-right focus:outline-none focus:ring-1 focus:ring-brand"
      />
      <span className="text-xs text-muted-foreground">{suffix}</span>
    </div>
  )
}

function Toggle({ checked, onChange }: Readonly<{ checked: boolean; onChange: (v: boolean) => void }>) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={[
        'relative w-9 h-5 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-1 focus:ring-offset-[#1a1a22]',
        checked ? 'bg-brand' : 'bg-[#26262e]',
      ].join(' ')}
    >
      <span
        className={[
          'absolute left-0 top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5',
        ].join(' ')}
      />
    </button>
  )
}

function ActionBtn({ icon: Icon, label, onClick, disabled, title }: Readonly<{
  icon: React.ElementType
  label: string
  onClick: () => void
  disabled?: boolean
  title?: string
}>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
      {label}
    </button>
  )
}

import { useState, useCallback } from 'react'
import { X, FolderOpen, FolderInput, Download, Upload, Trash2 } from 'lucide-react'
import { useSettingsStore } from '../stores/settingsStore'
import { useProjectStore } from '../stores/projectStore'
import { useVideoStore } from '../stores/videoStore'
import { useProject } from '../hooks/useProject'
import { useToastStore } from '../stores/toastStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useTimelineStore } from '../stores/timelineStore'

interface Props {
  open: boolean
  onClose: () => void
}

export function SettingsDialog({ open, onClose }: Readonly<Props>) {
  const seekStep       = useSettingsStore((s) => s.seekStep)
  const seekStepLarge  = useSettingsStore((s) => s.seekStepLarge)
  const showWaveform   = useSettingsStore((s) => s.showWaveform)
  const setSeekStep      = useSettingsStore((s) => s.setSeekStep)
  const setSeekStepLarge = useSettingsStore((s) => s.setSeekStepLarge)
  const setShowWaveform  = useSettingsStore((s) => s.setShowWaveform)

  const projectStorageFolder    = useSettingsStore((s) => s.projectStorageFolder)
  const setProjectStorageFolder = useSettingsStore((s) => s.setProjectStorageFolder)
  const currentVideoId          = useProjectStore((s) => s.currentVideoId)
  const videoFile               = useVideoStore((s) => s.file)
  const showToast               = useToastStore((s) => s.showToast)

  const { saveProject, loadProject } = useProject()

  const [isWorking, setIsWorking] = useState(false)

  const resolvedFolder = projectStorageFolder ?? '(default — AppData/projects)'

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
    showToast(`Storage folder set to: ${res.data}`, 'success')
  }, [setProjectStorageFolder, showToast])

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
      showToast('No auto-saved project to delete.', 'info')
      return
    }
    setIsWorking(true)
    try {
      const folder = projectStorageFolder ?? await electron.getDefaultStorageFolder()
      await electron.deleteAutoSaveProject(folder, currentVideoId)
      // Clear segments and timeline as well
      useSegmentStore.getState().reset()
      useTimelineStore.getState().reset()
      showToast('Auto-saved project data deleted.', 'success')
    } finally {
      setIsWorking(false)
    }
  }, [currentVideoId, projectStorageFolder, showToast])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#1a1a22] border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <h2 className="text-sm font-semibold text-foreground">Settings</h2>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5 overflow-y-auto">
          {/* Playback */}
          <Section label="Playback">
            <Row label="Arrow key seek" hint="← / →">
              <NumInput value={seekStep} onChange={setSeekStep} min={1} max={60} suffix="s" />
            </Row>
            <Row label="Shift + arrow seek" hint="Shift+← / →">
              <NumInput value={seekStepLarge} onChange={setSeekStepLarge} min={5} max={300} suffix="s" />
            </Row>
          </Section>

          {/* Timeline */}
          <Section label="Timeline">
            <Row label="Show waveform" hint="Audio visualization">
              <Toggle checked={showWaveform} onChange={setShowWaveform} />
            </Row>
          </Section>

          {/* Project Storage */}
          <Section label="Project Storage">
            {/* Current folder path */}
            <div className="bg-[#111115] border border-border rounded-lg px-3 py-2 mb-3">
              <p className="text-[10px] text-muted-foreground mb-0.5">Storage Folder</p>
              <p
                className="text-[11px] font-mono text-foreground truncate"
                title={projectStorageFolder ?? undefined}
              >
                {resolvedFolder}
              </p>
            </div>

            {/* Action buttons */}
            <div className="grid grid-cols-2 gap-2">
              <ActionBtn
                icon={FolderOpen}
                label="Open Folder"
                onClick={handleOpenFolder}
                title="Open the projects folder in Explorer"
              />
              <ActionBtn
                icon={FolderInput}
                label="Change Folder"
                onClick={handleChangeFolder}
                title="Choose a different folder for auto-saved projects"
              />
              <ActionBtn
                icon={Download}
                label="Export Project"
                onClick={handleExport}
                disabled={!videoFile}
                title="Export current project as a .pcs file"
              />
              <ActionBtn
                icon={Upload}
                label="Import Project"
                onClick={handleImport}
                title="Load a .pcs project file"
              />
            </div>

            {/* Delete — destructive, full width */}
            <button
              type="button"
              onClick={handleDeleteSaved}
              disabled={!currentVideoId || isWorking}
              title="Delete the auto-saved JSON for the current video"
              className="mt-2 w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Saved Project Data
            </button>
          </Section>
        </div>

        <div className="px-5 py-3 border-t border-border flex-shrink-0">
          <p className="text-[10px] text-muted-foreground">Settings are saved automatically.</p>
        </div>
      </div>
    </div>
  )
}

// ── Sub-components ──────────────────────────────────────────────────────────────

function Section({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-3">
        {label}
      </p>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

function Row({ label, hint, children }: Readonly<{ label: string; hint: string; children: React.ReactNode }>) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-xs text-foreground">{label}</p>
        <p className="text-[10px] text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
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
          'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform',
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
      className="flex items-center gap-2 py-2 px-3 rounded-lg text-xs border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
      {label}
    </button>
  )
}

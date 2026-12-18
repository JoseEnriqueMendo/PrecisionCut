import { create } from 'zustand'
import type { Lang } from '../i18n'

const KEY = 'pcs_settings_v1'

interface Persisted {
  seekStep: number
  seekStepLarge: number
  showWaveform: boolean
  autoFitTimeline: boolean
  keyIn: string
  keyOut: string
  leftPanelOpen: boolean
  rightPanelOpen: boolean
  projectStorageFolder: string | null
  snapshotFolder: string | null
  cutOutputFolder: string | null
  mergeOutputFolder: string | null
  language: Lang
}

function load(): Persisted {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } }
  catch { return defaults() }
}

function defaults(): Persisted {
  return {
    seekStep: 5,
    seekStepLarge: 30,
    showWaveform: false,
    autoFitTimeline: true,
    keyIn: 'i',
    keyOut: 'o',
    leftPanelOpen: true,
    rightPanelOpen: true,
    projectStorageFolder: null,
    snapshotFolder: null,
    cutOutputFolder: null,
    mergeOutputFolder: null,
    language: navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en',
  }
}

function save(p: Persisted) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ignore */ }
}

interface SettingsState extends Persisted {
  setSeekStep: (v: number) => void
  setSeekStepLarge: (v: number) => void
  setShowWaveform: (v: boolean) => void
  setAutoFitTimeline: (v: boolean) => void
  setKeyIn: (v: string) => void
  setKeyOut: (v: string) => void
  setLeftPanelOpen: (v: boolean) => void
  setRightPanelOpen: (v: boolean) => void
  setProjectStorageFolder: (v: string | null) => void
  setSnapshotFolder: (v: string | null) => void
  setCutOutputFolder: (v: string | null) => void
  setMergeOutputFolder: (v: string | null) => void
  setLanguage: (v: Lang) => void
}

const initial = load()

export const useSettingsStore = create<SettingsState>((set, get) => {
  function update(patch: Partial<Persisted>) {
    set(patch)
    const s = get()
    save({
      seekStep: s.seekStep,
      seekStepLarge: s.seekStepLarge,
      showWaveform: s.showWaveform,
      autoFitTimeline: s.autoFitTimeline,
      keyIn: s.keyIn,
      keyOut: s.keyOut,
      leftPanelOpen: s.leftPanelOpen,
      rightPanelOpen: s.rightPanelOpen,
      projectStorageFolder: s.projectStorageFolder,
      snapshotFolder: s.snapshotFolder,
      cutOutputFolder: s.cutOutputFolder,
      mergeOutputFolder: s.mergeOutputFolder,
      language: s.language,
    })
  }
  return {
    ...initial,
    setSeekStep:              (v) => update({ seekStep: v }),
    setSeekStepLarge:         (v) => update({ seekStepLarge: v }),
    setShowWaveform:          (v) => update({ showWaveform: v }),
    setAutoFitTimeline:       (v) => update({ autoFitTimeline: v }),
    setKeyIn:                 (v) => update({ keyIn: v }),
    setKeyOut:                (v) => update({ keyOut: v }),
    setLeftPanelOpen:         (v) => update({ leftPanelOpen: v }),
    setRightPanelOpen:        (v) => update({ rightPanelOpen: v }),
    setProjectStorageFolder:  (v) => update({ projectStorageFolder: v }),
    setSnapshotFolder:        (v) => update({ snapshotFolder: v }),
    setCutOutputFolder:       (v) => update({ cutOutputFolder: v }),
    setMergeOutputFolder:     (v) => update({ mergeOutputFolder: v }),
    setLanguage:              (v) => update({ language: v }),
  }
})

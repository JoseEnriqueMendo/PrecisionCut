import { create } from 'zustand'

const KEY = 'pcs_settings_v1'

interface Persisted {
  seekStep: number
  seekStepLarge: number
  showWaveform: boolean
  leftPanelOpen: boolean
  rightPanelOpen: boolean
  projectStorageFolder: string | null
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
    leftPanelOpen: true,
    rightPanelOpen: true,
    projectStorageFolder: null,
  }
}

function save(p: Persisted) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ignore */ }
}

interface SettingsState extends Persisted {
  setSeekStep: (v: number) => void
  setSeekStepLarge: (v: number) => void
  setShowWaveform: (v: boolean) => void
  setLeftPanelOpen: (v: boolean) => void
  setRightPanelOpen: (v: boolean) => void
  setProjectStorageFolder: (v: string | null) => void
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
      leftPanelOpen: s.leftPanelOpen,
      rightPanelOpen: s.rightPanelOpen,
      projectStorageFolder: s.projectStorageFolder,
    })
  }
  return {
    ...initial,
    setSeekStep:              (v) => update({ seekStep: v }),
    setSeekStepLarge:         (v) => update({ seekStepLarge: v }),
    setShowWaveform:          (v) => update({ showWaveform: v }),
    setLeftPanelOpen:         (v) => update({ leftPanelOpen: v }),
    setRightPanelOpen:        (v) => update({ rightPanelOpen: v }),
    setProjectStorageFolder:  (v) => update({ projectStorageFolder: v }),
  }
})

import { app, BrowserWindow, Menu } from 'electron'
import { join } from 'node:path'
import { spawn, ChildProcess } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { registerIpcHandlers } from '../ipc/handlers'

let mainWindow: BrowserWindow | null = null
let backendProcess: ChildProcess | null = null

const BACKEND_PORT = 8765
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// ── Window state persistence ───────────────────────────────────────────────────

interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized: boolean
}

function getWindowStatePath(): string {
  return join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState(): WindowState {
  try {
    return JSON.parse(readFileSync(getWindowStatePath(), 'utf-8')) as WindowState
  } catch {
    return { width: 1440, height: 900, maximized: false }
  }
}

function saveWindowState(win: BrowserWindow): void {
  const maximized = win.isMaximized()
  const bounds    = maximized ? undefined : win.getBounds()
  const state: WindowState = {
    width:     bounds?.width  ?? 1440,
    height:    bounds?.height ?? 900,
    x:         bounds?.x,
    y:         bounds?.y,
    maximized,
  }
  try {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileSync(getWindowStatePath(), JSON.stringify(state))
  } catch { /* ignore */ }
}

// ── Backend ────────────────────────────────────────────────────────────────────

function startBackend(): void {
  const pythonExe = process.platform === 'win32' ? 'python' : 'python3'

  const backendPath = isDev
    ? join(__dirname, '../../src/backend/main.py')
    : join(process.resourcesPath, 'backend/main.py')

  console.log('[main] Starting backend:', backendPath)

  const childEnv = { ...process.env, PRECISIONCUT_PORT: String(BACKEND_PORT) }
  delete childEnv.ELECTRON_RUN_AS_NODE

  backendProcess = spawn(
    pythonExe,
    [backendPath],
    {
      env: childEnv,
      cwd: isDev ? join(__dirname, '../../src/backend') : join(process.resourcesPath, 'backend'),
    }
  )

  backendProcess.stdout?.on('data', (d) => console.log('[backend]', d.toString().trim()))
  backendProcess.stderr?.on('data', (d) => console.error('[backend]', d.toString().trim()))
  backendProcess.on('close', (code) => console.log('[backend] exited with code', code))
}

function stopBackend(): void {
  if (backendProcess) {
    backendProcess.kill()
    backendProcess = null
  }
}

// ── Window ─────────────────────────────────────────────────────────────────────

function createWindow(): void {
  const state = loadWindowState()

  mainWindow = new BrowserWindow({
    width:     state.width,
    height:    state.height,
    x:         state.x,
    y:         state.y,
    minWidth:  1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0a0c',
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    trafficLightPosition: { x: 16, y: 16 },
    frame: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  Menu.setApplicationMenu(null)

  mainWindow.once('ready-to-show', () => {
    if (state.maximized) mainWindow?.maximize()
    mainWindow?.show()
    mainWindow?.focus()
  })

  // Save window state on resize/move/maximize
  const persist = () => { if (mainWindow) saveWindowState(mainWindow) }
  mainWindow.on('resize',     persist)
  mainWindow.on('move',       persist)
  mainWindow.on('maximize',   persist)
  mainWindow.on('unmaximize', persist)

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => { mainWindow = null })
}

// ── App lifecycle ──────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  registerIpcHandlers()
  startBackend()

  // Give backend ~2s to boot before opening window
  setTimeout(createWindow, isDev ? 0 : 2000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  stopBackend()
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  stopBackend()
})

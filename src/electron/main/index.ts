import { app, BrowserWindow, Menu } from 'electron'
import { join } from 'node:path'
import { spawn, spawnSync, ChildProcess } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from 'node:fs'
import { registerIpcHandlers } from '../ipc/handlers'

let mainWindow: BrowserWindow | null = null
let backendProcess: ChildProcess | null = null

const BACKEND_PORT = 8765
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// ── Debug log file ─────────────────────────────────────────────────────────────
// Dev:  project root (out/main/ → ../../)
// Prod: %AppData%\PrecisionCut Studio\ (reliable) + dist/win-unpacked/ (visible in project)
function getLogDir(): string {
  if (isDev) return join(__dirname, '..', '..')
  try { return app.getPath('userData') } catch { return join(__dirname, '..', '..') }
}
function getExeDir(): string | null {
  if (isDev) return null
  try { return join(app.getPath('exe'), '..') } catch { return null }
}
function elog(msg: string): void {
  const line = `${new Date().toISOString()} [electron] ${msg}\n`
  process.stdout.write(line)
  try { appendFileSync(join(getLogDir(), 'precisioncut_electron.log'), line) } catch { /* ignore */ }
  // Also write next to the exe so logs are easy to find in the project during debugging.
  const exeDir = getExeDir()
  if (exeDir) {
    try { appendFileSync(join(exeDir, 'precisioncut_electron.log'), line) } catch { /* ignore */ }
  }
}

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

function findPythonExe(): string {
  if (process.platform !== 'win32') return 'python3'

  const candidates = ['python', 'python3', 'py']
  for (const candidate of candidates) {
    try {
      const r = spawnSync(candidate, ['--version'], { timeout: 2000 })
      if (r.status === 0 || (r.stderr?.toString() ?? '').startsWith('Python')) return candidate
    } catch { /* not in PATH */ }
  }

  const localApp = process.env.LOCALAPPDATA ?? ''
  for (const ver of ['Python313', 'Python312', 'Python311', 'Python310', 'Python39', 'Python38']) {
    const p = join(localApp, 'Programs', 'Python', ver, 'python.exe')
    if (existsSync(p)) return p
  }

  return 'python'
}

function startBackend(): void {
  const backendDir = isDev ? join(__dirname, '../../src/backend') : join(process.resourcesPath, 'backend')
  // Packaged build ships a PyInstaller exe; dev (or an old build) runs main.py with system Python.
  const bundledExe = join(backendDir, 'precisioncut-backend.exe')
  const useBundled = !isDev && existsSync(bundledExe)
  const command = useBundled ? bundledExe : findPythonExe()
  const args = useBundled ? [] : [join(backendDir, 'main.py')]

  elog(`Starting backend: ${command} ${args.join(' ')}`)

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PRECISIONCUT_PORT: String(BACKEND_PORT),
    // In prod, prefer the exe directory so Python logs appear next to the exe
    // (visible in the project during debugging). Falls back to userData via getLogDir().
    PRECISIONCUT_LOG_DIR: getExeDir() ?? getLogDir(),
  }
  delete childEnv.ELECTRON_RUN_AS_NODE

  // Bundled ffmpeg/ffprobe go first on PATH so shutil.which() picks them over any system install.
  const bundledBin = join(process.resourcesPath, 'bin')
  if (!isDev && existsSync(bundledBin)) {
    const pathKey = Object.keys(childEnv).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
    childEnv[pathKey] = `${bundledBin};${childEnv[pathKey] ?? ''}`
  }

  backendProcess = spawn(command, args, { env: childEnv, cwd: backendDir, windowsHide: true })

  backendProcess.stdout?.on('data', (d) => elog(`[backend stdout] ${d.toString().trim()}`))
  backendProcess.stderr?.on('data', (d) => elog(`[backend stderr] ${d.toString().trim()}`))
  backendProcess.on('close', (code) => elog(`[backend] exited with code ${code}`))
}

function stopBackend(): void {
  if (!backendProcess) return
  const pid = backendProcess.pid
  backendProcess = null
  if (pid === undefined) return
  if (process.platform === 'win32') {
    // Force-kill the entire process tree so file handles are released immediately.
    // A plain kill() sends SIGTERM which Python/uvicorn may ignore for several seconds,
    // leaving proxy files locked and preventing cache cleanup.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 3000 })
  } else {
    try { process.kill(-pid, 'SIGKILL') } catch { /* already gone */ }
  }
  elog(`[backend] force-killed pid=${pid}`)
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
      // Allow file:// URLs from the http://localhost dev renderer.
      // In production the renderer is already on file:// so this has no effect.
      webSecurity: !isDev,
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

// Enable Windows platform HEVC/H.265 decoder via Media Foundation.
// This lets Chromium play HEVC files natively without proxy transcoding.
// Windows 10/11 ships with the HEVC codec built-in (or free from the Store).
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport')
}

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

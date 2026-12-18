/**
 * Build script — compila y empaqueta PrecisionCut Studio para Windows.
 * Uso: node scripts/build-exe.js
 *
 * Nota: electron-builder descarga winCodeSign para actualizar recursos del exe.
 * En Windows sin modo Desarrollador activo, la extracción falla por symlinks macOS.
 * Este script pre-extrae el cache automáticamente para evitar ese error.
 */
const { execSync, spawnSync } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const ROOT = path.join(__dirname, '..')
const DIST_DIR = path.join(ROOT, 'dist')
const UNPACKED = path.join(DIST_DIR, 'win-unpacked', 'PrecisionCut Studio.exe')
const SEVENZIP = path.join(ROOT, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe')

function run(cmd, label) {
  console.log(`\n=== ${label} ===`)
  execSync(cmd, { cwd: ROOT, stdio: 'inherit', shell: true })
}

// Workaround: pre-extraer winCodeSign ignorando errores de symlinks macOS.
// electron-builder necesita rcedit-x64.exe (Windows) pero el .7z también
// contiene symlinks macOS que no se pueden crear sin permisos de admin.
function ensureWinCodeSignCache() {
  const cacheDir = path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'winCodeSign')
  const targetDir = path.join(cacheDir, 'winCodeSign-2.6.0')
  const rcedit = path.join(targetDir, 'rcedit-x64.exe')

  if (fs.existsSync(rcedit)) {
    console.log('winCodeSign cache OK — saltando pre-extracción')
    return
  }

  console.log('Pre-extrayendo winCodeSign cache...')
  const archives = fs.existsSync(cacheDir)
    ? fs.readdirSync(cacheDir).filter(f => f.endsWith('.7z')).map(f => path.join(cacheDir, f))
    : []

  if (archives.length === 0) {
    console.log('No hay cache descargado aún — electron-builder lo descargará (puede tardar)')
    return
  }

  // Extraer el más reciente ignorando errores (symlinks macOS)
  const latest = archives.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  fs.mkdirSync(targetDir, { recursive: true })

  spawnSync(SEVENZIP, ['x', '-y', '-bd', latest, `-o${targetDir}`], { encoding: 'utf8' })
  if (fs.existsSync(rcedit)) {
    console.log('winCodeSign pre-extraído correctamente')
  } else {
    console.warn('Advertencia: rcedit-x64.exe no encontrado tras extracción')
  }
}

console.log('PrecisionCut Studio — Build para Windows')
console.log('=========================================')

// Deshabilitar auto-detección de certificados de firma
process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false'

// Pre-extraer winCodeSign si es necesario
ensureWinCodeSignCache()

// 1. Compilar frontend + main + preload
run('npx electron-vite build', 'Compilando con electron-vite')

// 1.2. Compilar el backend Python a un exe (la otra PC no necesita Python).
// ponytail: usa el Python del sistema; venv dedicado si paquetes ajenos empiezan a inflar el bundle.
const PY_BUILD = path.join(ROOT, 'build')
run('python -m pip install --quiet pyinstaller -r requirements.txt', 'Instalando PyInstaller + deps del backend')
run(
  'python -m PyInstaller --noconfirm --onedir --name precisioncut-backend' +
    ` --distpath "${path.join(PY_BUILD, 'pybackend')}" --workpath "${path.join(PY_BUILD, 'pyi')}" --specpath "${path.join(PY_BUILD, 'pyi')}"` +
    ` --paths "${path.join(ROOT, 'src', 'backend')}" --collect-submodules uvicorn --collect-submodules api` +
    ` "${path.join(ROOT, 'src', 'backend', 'main.py')}"`,
  'Compilando backend con PyInstaller',
)

// 1.3. Localizar ffmpeg/ffprobe del sistema para incluirlos en el paquete.
function whichExe(name) {
  const r = spawnSync('where', [name], { encoding: 'utf8' })
  const first = (r.stdout || '').split(/\r?\n/).find(Boolean)
  if (!first) {
    console.error(`✗ ${name} no encontrado en PATH — instálalo (winget install Gyan.FFmpeg) y reintenta.`)
    process.exit(1)
  }
  return first.trim()
}
const FFMPEG_BINS = ['ffmpeg', 'ffprobe'].map(whichExe)

// 1.5. Limpiar salida anterior para que rcedit pueda modificar el exe sin colisiones
console.log('\n=== Limpiando salida anterior ===')
const UNPACKED_DIR = path.join(DIST_DIR, 'win-unpacked')

// Espera sincrónica simple (Atomics.wait no bloquea el hilo principal en worker
// pero en el main thread de Node podemos usarlo si SharedArrayBuffer está activo;
// fallback: ping con timeout de Windows).
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    // Si SharedArrayBuffer no está disponible, usamos ping como temporizador.
    const secs = Math.max(1, Math.ceil(ms / 1000))
    spawnSync('ping', ['-n', String(secs + 1), '127.0.0.1'], { stdio: 'ignore' })
  }
}

// Mata el exe de Electron y los procesos Python del backend.
// En un script de build es aceptable matar python.exe en general
// ya que la app lo lanza como hijo y Windows no lo mata automáticamente.
for (const exe of ['PrecisionCut Studio.exe', 'python.exe', 'python3.exe', 'py.exe']) {
  spawnSync('taskkill', ['/F', '/IM', exe], { stdio: 'ignore', shell: false })
}

// Por si acaso: también matar por puerto 8765 (proceso que ya cerró el socket
// pero todavía tiene handles abiertos).
;(function killByPort() {
  const r = spawnSync('netstat', ['-ano'], { encoding: 'utf8', shell: false })
  if (!r.stdout) return
  for (const line of r.stdout.split('\n')) {
    if (line.includes(':8765')) {
      const pid = line.trim().split(/\s+/).pop()
      if (pid && /^\d+$/.test(pid) && pid !== '0') {
        spawnSync('taskkill', ['/F', '/PID', pid], { stdio: 'ignore' })
      }
    }
  }
})()

// Esperar a que Windows libere los handles de los procesos terminados.
console.log('  Esperando que el SO libere handles…')
sleepSync(2000)

// Limpiar el directorio desempaquetado anterior.
//
// Estrategia:
//   1. Intentar rename → el nombre nuevo queda en dist/ y lo borramos al final.
//      rename() funciona aunque el Explorador o el indexador tengan handles abiertos
//      porque solo mueve la entrada de directorio, sin tocar los archivos.
//   2. Si rename falla, intentar rd /s /q (cmd nativo) con reintentos.
//   3. Al terminar el build, limpiar los directorios .old.* que hayan quedado.
if (fs.existsSync(UNPACKED_DIR)) {
  const staleDir = UNPACKED_DIR + '.old.' + Date.now()
  let cleared = false

  // Paso 1 — rename (más rápido y funciona aunque haya handles abiertos)
  try {
    fs.renameSync(UNPACKED_DIR, staleDir)
    console.log('✓ win-unpacked anterior movido (se borrará al terminar el build)')
    cleared = true
  } catch {
    // Paso 2 — rd /s /q con reintentos
    for (let attempt = 1; attempt <= 3; attempt++) {
      spawnSync('cmd', ['/c', 'rd', '/s', '/q', UNPACKED_DIR], { stdio: 'ignore' })
      if (!fs.existsSync(UNPACKED_DIR)) { cleared = true; break }
      if (attempt < 3) {
        console.log(`  Directorio bloqueado, reintentando en 3s (intento ${attempt}/3)…`)
        sleepSync(3000)
      }
    }
    if (cleared) console.log('✓ win-unpacked anterior eliminado')
  }

  if (!cleared) {
    console.error(`✗ No se pudo limpiar ${UNPACKED_DIR}.`)
    console.error('  Cierra el Explorador si apunta a esa carpeta y vuelve a intentarlo.')
    process.exit(1)
  }
}

// 2. Generar solo win-unpacked; el portable se arma al final, ya con backend y ffmpeg dentro
run('npx electron-builder --win dir', 'Empaquetando con electron-builder')

// 3. Copiar backend manualmente al directorio de recursos
// (Workaround: electron-builder tiene un race condition con extraResources en
// Windows cuando asar=false — el indexador de archivos bloquea el directorio
// recién creado antes de que Electron pueda desempaquetar. Copiando después
// del packaging se evita este conflicto.)
console.log('\n=== Copiando backend a resources ===')
const BACKEND_SRC = path.join(PY_BUILD, 'pybackend', 'precisioncut-backend')
const BACKEND_DEST = path.join(DIST_DIR, 'win-unpacked', 'resources', 'backend')

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    if (entry.name === '__pycache__') continue // Skip cache files
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath)
    } else {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

if (fs.existsSync(path.join(DIST_DIR, 'win-unpacked'))) {
  copyDirSync(BACKEND_SRC, BACKEND_DEST)
  console.log(`✓ Backend copiado a: ${BACKEND_DEST}`)

  const BIN_DEST = path.join(DIST_DIR, 'win-unpacked', 'resources', 'bin')
  fs.mkdirSync(BIN_DEST, { recursive: true })
  for (const bin of FFMPEG_BINS) {
    fs.copyFileSync(bin, path.join(BIN_DEST, path.basename(bin)))
    // FFmpeg es GPL: redistribuirlo exige incluir su licencia.
    const license = path.join(path.dirname(bin), '..', 'LICENSE')
    if (fs.existsSync(license)) fs.copyFileSync(license, path.join(BIN_DEST, 'FFMPEG-LICENSE.txt'))
  }
  console.log(`✓ ffmpeg/ffprobe copiados a: ${BIN_DEST}`)
} else {
  console.error('✗ win-unpacked no encontrado — el backend no fue copiado')
  process.exit(1)
}

// 3.5. Portable a partir de la carpeta ya completa (antes salía sin backend)
run(`npx electron-builder --win portable --prepackaged "${path.join(DIST_DIR, 'win-unpacked')}"`, 'Generando exe portable')

// 4. Verificar resultado
console.log('\n=== Resultado ===')
const portable = fs.readdirSync(DIST_DIR)
  .filter(f => f.endsWith('.exe') && !f.includes('unpacked'))
  .map(f => path.join(DIST_DIR, f))

if (portable.length > 0) {
  portable.forEach(f => {
    const mb = (fs.statSync(f).size / 1024 / 1024).toFixed(1)
    console.log(`✓ Portable (${mb} MB): ${f}`)
  })
}

if (fs.existsSync(UNPACKED)) {
  const mb = (fs.statSync(UNPACKED).size / 1024 / 1024).toFixed(1)
  console.log(`✓ Carpeta desempaquetada (${mb} MB): ${path.dirname(UNPACKED)}`)
}

const hasOutput = fs.existsSync(UNPACKED) || portable.length > 0
if (!hasOutput) {
  console.error('✗ No se generó ningún ejecutable. Revisa los errores anteriores.')
  process.exit(1)
}

// 5. Borrar directorios .old.* que quedaron del rename anterior
const staleOld = fs.readdirSync(DIST_DIR)
  .filter(f => f.startsWith('win-unpacked.old.'))
  .map(f => path.join(DIST_DIR, f))
if (staleOld.length > 0) {
  console.log('\n=== Limpiando builds anteriores ===')
  for (const d of staleOld) {
    spawnSync('cmd', ['/c', 'rd', '/s', '/q', d], { stdio: 'ignore' })
    if (!fs.existsSync(d)) console.log(`✓ Eliminado: ${path.basename(d)}`)
    else console.log(`  (en uso, se eliminará en el próximo build): ${path.basename(d)}`)
  }
}

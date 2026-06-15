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

// 2. Empaquetar con electron-builder
run('npx electron-builder --win portable', 'Empaquetando con electron-builder')

// 3. Verificar resultado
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

if (!fs.existsSync(UNPACKED) && portable.length === 0) {
  console.error('✗ No se generó ningún ejecutable. Revisa los errores anteriores.')
  process.exit(1)
}

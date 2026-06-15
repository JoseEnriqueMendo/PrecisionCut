/**
 * Dev launcher — removes ELECTRON_RUN_AS_NODE before spawning electron-vite.
 * Required when developing inside VS Code / Claude Code (Electron apps that set this var).
 */
const { spawn } = require('child_process')
const path = require('path')

delete process.env.ELECTRON_RUN_AS_NODE

const binDir = path.join(__dirname, '..', 'node_modules', '.bin')
const cmd = process.platform === 'win32' ? 'electron-vite.cmd' : 'electron-vite'
const binPath = path.join(binDir, cmd)

const child = spawn(binPath, ['dev'], {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
})

child.on('exit', (code) => process.exit(code || 0))

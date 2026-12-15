import { spawnSync } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'
import { ensureElectronBinary, runDesktopPrepare } from './prepare-desktop.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')

function runNodeCli(scriptPath, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...extraEnv,
    },
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const previewMode = args.includes('--preview')
  const skipBuild = args.includes('--skip-build')
  const builderArgs = args.filter((arg) => arg !== '--preview' && arg !== '--skip-build')

  ensureElectronBinary()

  if (!skipBuild) {
    const payloadBin = path.join(projectRoot, 'node_modules', 'payload', 'bin.js')
    const mergedNodeOptions = [process.env.NODE_OPTIONS, '--no-deprecation'].filter(Boolean).join(' ')
    runNodeCli(payloadBin, ['build'], { NODE_OPTIONS: mergedNodeOptions })
  }

  await runDesktopPrepare()

  if (previewMode) {
    const electronCli = path.join(projectRoot, 'node_modules', 'electron', 'cli.js')
    runNodeCli(electronCli, ['.'])
    return
  }

  const builderCli = path.join(projectRoot, 'node_modules', 'electron-builder', 'cli.js')
  runNodeCli(builderCli, builderArgs)
}

main().catch((error) => {
  console.error('Error construyendo la aplicación de escritorio:', error)
  process.exit(1)
})

import { spawn } from 'child_process'
import crypto from 'crypto'
import http from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import { ensureElectronBinary } from './prepare-desktop.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')

const DEV_PORT = process.env.PORT || '3000'
const DEV_URL = `http://127.0.0.1:${DEV_PORT}`

function isServerReady() {
  return new Promise((resolve) => {
    const req = http.get(`${DEV_URL}/api/wowmedia/state`, (res) => {
      res.resume()
      resolve(typeof res.statusCode === 'number' && res.statusCode < 500)
    })
    req.on('error', () => resolve(false))
    req.setTimeout(1200, () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForDevServer(nextProc) {
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    if (nextProc.exitCode !== null) {
      throw new Error(`El servidor de desarrollo terminó con código ${nextProc.exitCode}.`)
    }
    if (await isServerReady()) return
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`Tiempo de espera agotado esperando a ${DEV_URL}`)
}

async function main() {
  ensureElectronBinary()

  const nextBin = path.join(projectRoot, 'node_modules', 'next', 'dist', 'bin', 'next')
  const mergedNodeOptions = [process.env.NODE_OPTIONS, '--no-deprecation'].filter(Boolean).join(' ')
  const bootId = crypto.randomUUID()
  const internalToken = crypto.randomBytes(24).toString('hex')

  const nextProc = spawn(
    process.execPath,
    [nextBin, 'dev', '--port', DEV_PORT, '--hostname', '127.0.0.1'],
    {
      cwd: projectRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_OPTIONS: mergedNodeOptions,
        WOWMEDIA_BOOT_ID: bootId,
        WOWMEDIA_INTERNAL_TOKEN: internalToken,
      },
    },
  )

  const cleanup = () => {
    if (nextProc.exitCode === null) {
      nextProc.kill('SIGTERM')
    }
  }
  process.on('SIGINT', cleanup)
  process.on('SIGTERM', cleanup)

  await waitForDevServer(nextProc)

  const electronCli = path.join(projectRoot, 'node_modules', 'electron', 'cli.js')
  const electronProc = spawn(process.execPath, [electronCli, '.'], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      WOWMEDIA_DEV_URL: DEV_URL,
      WOWMEDIA_BOOT_ID: bootId,
      WOWMEDIA_INTERNAL_TOKEN: internalToken,
    },
  })

  electronProc.on('exit', (code) => {
    cleanup()
    process.exit(code ?? 0)
  })
}

main().catch((error) => {
  console.error('Error iniciando el modo escritorio en desarrollo:', error)
  process.exit(1)
})

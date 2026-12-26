/**
 * Administrador servidor-only del túnel HTTPS (`cloudflared`) para generar URLs
 * válidas (`https://*.trycloudflare.com`) aceptadas por TikTok LIVE Studio.
 */

import 'server-only'
import { spawn, spawnSync, type ChildProcess } from 'child_process'
import fs from 'fs'
import http from 'http'
import https from 'https'
import path from 'path'
import {
  resolveElectronCtrlPort,
  resolveElectronInternalToken,
  resolveElectronUserDataDirs,
} from '@/lib/tiktok-connector'

export type TunnelStatusState = {
  status: 'idle' | 'downloading' | 'starting' | 'connected' | 'error' | 'stopped'
  publicUrl: string | null
  error: string | null
  updatedAt: string
  mode?: 'electron' | 'node' | 'env'
}

type NodeTunnelStore = {
  proc: ChildProcess | null
  downloadPromise: Promise<string> | null
  state: TunnelStatusState
}

const globalTunnelRef = globalThis as typeof globalThis & {
  __wowmediaNodeTunnel?: NodeTunnelStore
}

function getNodeTunnelStore(): NodeTunnelStore {
  if (!globalTunnelRef.__wowmediaNodeTunnel) {
    globalTunnelRef.__wowmediaNodeTunnel = {
      proc: null,
      downloadPromise: null,
      state: {
        status: 'idle',
        publicUrl: null,
        error: null,
        updatedAt: new Date().toISOString(),
        mode: 'node',
      },
    }
  }
  return globalTunnelRef.__wowmediaNodeTunnel
}

function getEnvHttpsPublicOrigin(): string | null {
  const candidates = [
    process.env.WOWMEDIA_PUBLIC_URL,
    process.env.WOWMEDIA_SITE_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
  ]
  for (const raw of candidates) {
    if (!raw) continue
    try {
      const parsed = new URL(raw.trim())
      const host = parsed.hostname.toLowerCase()
      if (parsed.protocol === 'https:' && host !== 'localhost' && host !== '127.0.0.1') {
        return parsed.origin
      }
    } catch {
      // Ignorar URL inválida
    }
  }
  return null
}

function requestElectronControl(
  ctrlPort: string,
  token: string | null,
  method: 'GET' | 'POST',
  endpoint: '/tunnel-status' | '/tunnel-start' | '/tunnel-stop',
): Promise<TunnelStatusState> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(ctrlPort),
        path: endpoint,
        method,
        timeout: 2500,
        headers: token ? { 'x-internal-token': token } : undefined,
      },
      (res) => {
        let body = ''
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`Control Electron respondió HTTP ${res.statusCode}`))
            return
          }
          try {
            const parsed = JSON.parse(body) as TunnelStatusState
            resolve({ ...parsed, mode: 'electron' })
          } catch {
            reject(new Error('Respuesta JSON inválida del control Electron'))
          }
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('Timeout consultando Electron')))
    req.on('error', reject)
    req.end()
  })
}

function getCloudflaredAssetInfo() {
  if (process.platform === 'win32') {
    const asset =
      process.arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe'
    return {
      exeName: 'cloudflared.exe',
      url: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
    }
  }
  const linuxAsset =
    process.arch === 'arm64'
      ? 'cloudflared-linux-arm64'
      : process.arch === 'arm'
        ? 'cloudflared-linux-arm'
        : 'cloudflared-linux-amd64'
  return {
    exeName: 'cloudflared',
    url: `https://github.com/cloudflare/cloudflared/releases/latest/download/${linuxAsset}`,
  }
}

function resolveLocalCloudflaredBinary(): string | null {
  const { exeName } = getCloudflaredAssetInfo()
  const candidates = [
    path.join(process.cwd(), 'electron-bundle', 'bin', exeName),
    path.join(process.cwd(), 'electron', 'bin-cache', exeName),
    ...resolveElectronUserDataDirs().map((dir) => path.join(dir, 'bin', exeName)),
  ]
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 500000) {
        return candidate
      }
    } catch {
      // Continuar
    }
  }

  try {
    const probe = spawnSync(/*turbopackIgnore: true*/ exeName, ['--version'], {
      windowsHide: true,
      timeout: 2500,
      stdio: 'ignore',
    })
    if (probe.status === 0) return exeName
  } catch {
    // No está en PATH
  }
  return null
}

function downloadFileWithRedirects(
  downloadUrl: string,
  destPath: string,
  redirectsLeft = 10,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const tmpPath = `${destPath}.tmp`
    const req = https.get(
      downloadUrl,
      { headers: { 'User-Agent': 'WOWMEDIA-LIVE-Tunnel' }, timeout: 30000 },
      (res) => {
        const status = res.statusCode || 0
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume()
          if (redirectsLeft <= 0) {
            reject(new Error('Demasiadas redirecciones descargando cloudflared.'))
            return
          }
          const nextUrl = new URL(res.headers.location, downloadUrl).toString()
          downloadFileWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject)
          return
        }

        if (status !== 200) {
          res.resume()
          reject(new Error(`No se pudo descargar cloudflared (HTTP ${status}).`))
          return
        }

        fs.mkdirSync(path.dirname(destPath), { recursive: true })
        const out = fs.createWriteStream(tmpPath)
        res.pipe(out)
        out.on('finish', () => {
          out.close(() => {
            try {
              const size = fs.statSync(tmpPath).size
              if (size < 1000000) {
                fs.rmSync(tmpPath, { force: true })
                reject(new Error('Binario descargado de cloudflared incompleto.'))
                return
              }
              fs.renameSync(tmpPath, destPath)
              if (process.platform !== 'win32') {
                fs.chmodSync(destPath, 0o755)
              }
              resolve(destPath)
            } catch (err) {
              reject(err)
            }
          })
        })
        out.on('error', (err) => {
          fs.rmSync(tmpPath, { force: true })
          reject(err)
        })
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('Tiempo agotado descargando cloudflared.'))
    })
    req.on('error', (err) => {
      fs.rmSync(tmpPath, { force: true })
      reject(err)
    })
  })
}

async function ensureNodeCloudflaredBinary(): Promise<string> {
  const existing = resolveLocalCloudflaredBinary()
  if (existing) return existing

  const store = getNodeTunnelStore()
  if (!store.downloadPromise) {
    const { exeName, url } = getCloudflaredAssetInfo()
    const targetDir = resolveElectronUserDataDirs()[0] ?? path.join(process.cwd(), 'data')
    const destPath = path.join(targetDir, 'bin', exeName)
    store.state = {
      status: 'downloading',
      publicUrl: null,
      error: null,
      updatedAt: new Date().toISOString(),
      mode: 'node',
    }
    store.downloadPromise = downloadFileWithRedirects(url, destPath).finally(() => {
      store.downloadPromise = null
    })
  }
  return store.downloadPromise
}

function stopNodeTunnel(markStopped = false): TunnelStatusState {
  const store = getNodeTunnelStore()
  if (store.proc) {
    const proc = store.proc
    store.proc = null
    try {
      proc.kill('SIGTERM')
    } catch {
      // Ignorar
    }
  }
  if (markStopped) {
    store.state = {
      status: 'stopped',
      publicUrl: null,
      error: null,
      updatedAt: new Date().toISOString(),
      mode: 'node',
    }
  }
  return { ...store.state }
}

async function launchNodeTunnel(localPort: string): Promise<void> {
  const store = getNodeTunnelStore()
  try {
    const bin = await ensureNodeCloudflaredBinary()
    const targetUrl = `http://127.0.0.1:${localPort}`

    store.state = {
      status: 'starting',
      publicUrl: null,
      error: null,
      updatedAt: new Date().toISOString(),
      mode: 'node',
    }

    const proc = spawn(
      /*turbopackIgnore: true*/ bin,
      ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', targetUrl],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
    store.proc = proc

    const inspect = (chunk: Buffer) => {
      const text = chunk.toString()
      const match = text.match(/(https:\/\/[a-z0-9-]+\.trycloudflare\.com)\b/i)
      if (match && store.proc === proc) {
        store.state = {
          status: 'connected',
          publicUrl: match[1],
          error: null,
          updatedAt: new Date().toISOString(),
          mode: 'node',
        }
      }
    }

    proc.stdout?.on('data', inspect)
    proc.stderr?.on('data', inspect)
    proc.on('error', (err) => {
      if (store.proc === proc) {
        store.proc = null
        store.state = {
          status: 'error',
          publicUrl: null,
          error: `No se pudo iniciar el túnel HTTPS: ${err.message}`,
          updatedAt: new Date().toISOString(),
          mode: 'node',
        }
      }
    })
    proc.on('exit', (code) => {
      if (store.proc === proc) {
        store.proc = null
        if (store.state.status !== 'stopped') {
          store.state = {
            status: 'error',
            publicUrl: null,
            error: `El túnel HTTPS finalizó (código ${code ?? 'desconocido'}).`,
            updatedAt: new Date().toISOString(),
            mode: 'node',
          }
        }
      }
    })
  } catch (err) {
    store.state = {
      status: 'error',
      publicUrl: null,
      error: err instanceof Error ? err.message : String(err),
      updatedAt: new Date().toISOString(),
      mode: 'node',
    }
  }
}

function startNodeTunnel(localPort: string): TunnelStatusState {
  const store = getNodeTunnelStore()
  if (
    store.state.status === 'connected' ||
    store.state.status === 'starting' ||
    store.state.status === 'downloading'
  ) {
    return { ...store.state }
  }

  stopNodeTunnel(false)
  store.state = {
    status: 'starting',
    publicUrl: null,
    error: null,
    updatedAt: new Date().toISOString(),
    mode: 'node',
  }
  void launchNodeTunnel(localPort)
  return { ...store.state }
}

/**
 * Obtiene el estado actual del túnel HTTPS para TikTok LIVE Studio.
 */
export async function getTikTokStudioTunnelStatus(): Promise<TunnelStatusState> {
  const envOrigin = getEnvHttpsPublicOrigin()
  if (envOrigin) {
    return {
      status: 'connected',
      publicUrl: envOrigin,
      error: null,
      updatedAt: new Date().toISOString(),
      mode: 'env',
    }
  }

  const ctrlPort = resolveElectronCtrlPort()
  if (ctrlPort) {
    try {
      return await requestElectronControl(
        ctrlPort,
        resolveElectronInternalToken(),
        'GET',
        '/tunnel-status',
      )
    } catch {
      // Fallback a estado Node si el control Electron no respondió
    }
  }

  return { ...getNodeTunnelStore().state }
}

/**
 * Inicia o reinicia el túnel HTTPS para TikTok LIVE Studio.
 */
export async function controlTikTokStudioTunnel(
  action: 'start' | 'stop',
  localPort = '3000',
): Promise<TunnelStatusState> {
  const envOrigin = getEnvHttpsPublicOrigin()
  if (envOrigin) {
    return {
      status: 'connected',
      publicUrl: envOrigin,
      error: null,
      updatedAt: new Date().toISOString(),
      mode: 'env',
    }
  }

  const ctrlPort = resolveElectronCtrlPort()
  if (ctrlPort) {
    try {
      return await requestElectronControl(
        ctrlPort,
        resolveElectronInternalToken(),
        'POST',
        action === 'stop' ? '/tunnel-stop' : '/tunnel-start',
      )
    } catch {
      // Fallback a modo Node si no hay Electron activo
    }
  }

  if (action === 'stop') return stopNodeTunnel(true)
  // Forzar reinicio limpio si venía de un estado error/stopped
  const store = getNodeTunnelStore()
  if (store.state.status === 'error' || store.state.status === 'stopped') {
    store.state = { ...store.state, status: 'idle' }
  }
  return startNodeTunnel(localPort)
}

const { app, BrowserWindow, Menu, clipboard, dialog, shell } = require('electron')
const { spawn } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const net = require('net')
const path = require('path')

const PREFERRED_PORT = Number(process.env.WOWMEDIA_PORT || 38450)
const HOSTNAME = '127.0.0.1'
const MAX_LOG_BYTES = 2 * 1024 * 1024

let mainWindow = null
let serverProcess = null
let tikTokWorker = null
let isQuitting = false
let activeContext = null
let internalToken = null

// Evita abrir múltiples instancias que compitan por el mismo puerto y archivo SQLite
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

/**
 * Convierte una ruta local en un URI `file:` válido para `@libsql/client` en Linux y Windows.
 */
function toLibsqlFileUrl(filePath) {
  const normalized = path.resolve(filePath).replace(/\\/g, '/')
  const encoded = normalized
    .replace(/%/g, '%25')
    .replace(/\?/g, '%3F')
    .replace(/#/g, '%23')
  return `file:${encoded}`
}

/**
 * Obtiene un secreto persistente por equipo para firmar sesiones locales de Payload CMS.
 */
function ensurePayloadSecret(userDataDir) {
  if (process.env.PAYLOAD_SECRET) return process.env.PAYLOAD_SECRET
  const secretPath = path.join(userDataDir, 'payload-secret.txt')
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim()
    if (existing.length >= 16) return existing
  } catch {
    // Generar un secreto nuevo si aún no existe
  }
  const generated = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(secretPath, generated, { mode: 0o600 })
  return generated
}

/**
 * Prepara las carpetas persistentes en el equipo del usuario y copia la base inicial si no existe.
 */
function prepareUserStorage() {
  const userDataDir = app.getPath('userData')
  const dataDir = path.join(userDataDir, 'data')
  const mediaDir = path.join(userDataDir, 'media')
  const logsDir = path.join(userDataDir, 'logs')

  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(mediaDir, { recursive: true })
  fs.mkdirSync(logsDir, { recursive: true })

  const dbPath = path.join(dataDir, 'wowmedia.db')
  if (!fs.existsSync(dbPath)) {
    const seedCandidates = app.isPackaged
      ? [path.join(process.resourcesPath, 'seed', 'wowmedia.db')]
      : [
          path.join(__dirname, '..', 'electron-bundle', 'seed', 'wowmedia.db'),
          path.join(__dirname, '..', 'data', 'wowmedia.db'),
        ]

    for (const candidate of seedCandidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 0) {
        fs.copyFileSync(candidate, dbPath)
        break
      }
    }
  }

  const logPath = path.join(logsDir, 'server.log')
  try {
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > MAX_LOG_BYTES) {
      fs.truncateSync(logPath, 0)
    }
  } catch {
    // Continuar aunque no se pueda rotar el log
  }

  return {
    userDataDir,
    dataDir,
    mediaDir,
    dbPath,
    logPath,
    payloadSecret: ensurePayloadSecret(userDataDir),
  }
}

/**
 * Intenta usar el puerto fijo preferido para mantener estables las URLs de OBS; si está ocupado, asigna uno libre.
 */
function canBindPort(port) {
  return new Promise((resolve) => {
    const tester = net.createServer()
    tester.unref()
    tester.once('error', () => resolve(false))
    tester.listen({ port, host: HOSTNAME }, () => {
      tester.close(() => resolve(true))
    })
  })
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen({ port: 0, host: HOSTNAME }, () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : PREFERRED_PORT
      server.close(() => resolve(port))
    })
  })
}

async function resolveServerPort() {
  if (await canBindPort(PREFERRED_PORT)) return PREFERRED_PORT
  return getFreePort()
}

function resolveStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone')
  }
  const preparedDir = path.join(__dirname, '..', 'electron-bundle', 'standalone')
  if (fs.existsSync(path.join(preparedDir, 'server.js'))) {
    return preparedDir
  }
  return path.join(__dirname, '..', '.next', 'standalone')
}

function checkHealth(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume()
      resolve(typeof res.statusCode === 'number' && res.statusCode < 500)
    })
    req.on('error', () => resolve(false))
    req.setTimeout(1500, () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function waitForServerReady(siteUrl, childProc, recentLogs) {
  const healthUrl = `${siteUrl}/api/wowmedia/state`
  const deadline = Date.now() + 45000

  while (Date.now() < deadline) {
    if (childProc && childProc.exitCode !== null) {
      throw new Error(
        `El servidor local se cerró inesperadamente (código ${childProc.exitCode}).\n\n${recentLogs.join('')}`,
      )
    }
    if (await checkHealth(healthUrl)) {
      return
    }
    await new Promise((r) => setTimeout(r, 250))
  }

  throw new Error(
    `Tiempo de espera agotado al iniciar el servidor local en ${siteUrl}.\n\n${recentLogs.join('')}`,
  )
}

// ---------------------------------------------------------------------------
// Worker TikTok Live Connector
// ---------------------------------------------------------------------------

function resolveTikTokWorkerPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone', 'tiktok-worker.cjs')
  }
  const devPath = path.join(__dirname, 'tiktok-worker.cjs')
  if (fs.existsSync(devPath)) return devPath
  return path.join(__dirname, '..', 'electron-bundle', 'standalone', 'tiktok-worker.cjs')
}

function pushEventToNextServer(event, siteUrl, token) {
  const body = JSON.stringify(event)
  const options = {
    hostname: HOSTNAME,
    port: new URL(siteUrl).port || 80,
    path: '/api/wowmedia/tiktok-push',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'x-internal-token': token,
    },
  }
  const req = http.request(options)
  req.on('error', () => { /* reintentar en próximo evento */ })
  req.write(body)
  req.end()
}

/**
 * Levanta un servidor HTTP mínimo en un puerto libre para recibir comandos
 * del proceso Next.js standalone y reenviarlos al worker via IPC.
 * Devuelve el puerto asignado.
 */
function startControlServer(token) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/tiktok-cmd') {
        res.writeHead(404).end()
        return
      }
      const auth = req.headers['x-internal-token']
      if (token && auth !== token) {
        res.writeHead(401).end()
        return
      }
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        try {
          const cmd = JSON.parse(body)
          if (tikTokWorker && tikTokWorker.exitCode === null) {
            tikTokWorker.send(cmd)
          }
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}')
        } catch {
          res.writeHead(400).end()
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const port = server.address()?.port
      resolve(port)
    })
    server.on('error', reject)
  })
}

function startTikTokWorker(siteUrl, token) {
  if (tikTokWorker) stopTikTokWorker()

  const workerPath = resolveTikTokWorkerPath()
  if (!fs.existsSync(workerPath)) {
    console.warn('[TikTok] Worker no encontrado en:', workerPath)
    return
  }

  tikTokWorker = spawn(process.execPath, [workerPath], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: process.env.NODE_ENV || 'production' },
  })

  tikTokWorker.stdout?.on('data', (d) => console.log('[TikTok worker]', d.toString().trim()))
  tikTokWorker.stderr?.on('data', (d) => console.warn('[TikTok worker err]', d.toString().trim()))

  tikTokWorker.on('message', (msg) => {
    if (!msg?.type) return
    pushEventToNextServer(msg, siteUrl, token)
  })

  tikTokWorker.on('exit', (code) => {
    console.log(`[TikTok worker] Proceso terminó con código ${code}`)
    if (tikTokWorker) tikTokWorker = null
  })

  console.log('[TikTok] Worker iniciado.')
}

function stopTikTokWorker() {
  if (!tikTokWorker || tikTokWorker.exitCode !== null) return
  const w = tikTokWorker
  tikTokWorker = null
  try { w.send({ type: 'disconnect' }) } catch { /* ignorar */ }
  setTimeout(() => {
    if (w.exitCode === null) try { w.kill('SIGTERM') } catch { /* ignorar */ }
  }, 1500).unref()
}

/**
 * Arranca el servidor Next.js standalone utilizando el runtime Node embebido en Electron.
 */
async function startEmbeddedServer(storage) {
  if (process.env.WOWMEDIA_DEV_URL) {
    const devUrl = process.env.WOWMEDIA_DEV_URL.replace(/\/+$/, '')
    await waitForServerReady(devUrl, null, [])
    return { siteUrl: devUrl, port: new URL(devUrl).port || '3000' }
  }

  const standaloneDir = resolveStandaloneDir()
  const serverEntry = path.join(standaloneDir, 'server.js')
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `No se encontró el servidor standalone en:\n${serverEntry}\n\nEjecuta primero "npm run desktop:prepare".`,
    )
  }

  const port = await resolveServerPort()
  const siteUrl = `http://${HOSTNAME}:${port}`
  const logStream = fs.createWriteStream(storage.logPath, { flags: 'a' })
  logStream.write(`\n--- Inicio WOWMEDIA LIVE (${new Date().toISOString()}) en ${siteUrl} ---\n`)

  const env = { ...process.env }
  // Evitar heredar flags de depuración incompatibles cuando ELECTRON_RUN_AS_NODE está activo
  delete env.NODE_OPTIONS

  // Token interno para que el worker TikTok pueda hacer push al servidor Next.js
  internalToken = crypto.randomBytes(24).toString('hex')
  const ctrlPort = await startControlServer(internalToken)

  const recentLogs = []
  const pushLog = (chunk) => {
    const text = chunk.toString()
    logStream.write(text)
    recentLogs.push(text)
    if (recentLogs.length > 40) recentLogs.shift()
  }

  const child = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOSTNAME,
      PORT: String(port),
      DATABASE_URI: toLibsqlFileUrl(storage.dbPath),
      WOWMEDIA_MEDIA_DIR: storage.mediaDir,
      WOWMEDIA_SITE_URL: siteUrl,
      PAYLOAD_SECRET: storage.payloadSecret,
      WOWMEDIA_INTERNAL_TOKEN: internalToken,
      WOWMEDIA_ELECTRON_CTRL_PORT: String(ctrlPort),
    },
  })

  serverProcess = child
  child.stdout?.on('data', pushLog)
  child.stderr?.on('data', pushLog)
  child.on('exit', () => {
    logStream.end()
    if (serverProcess === child) serverProcess = null
  })

  await waitForServerReady(siteUrl, child, recentLogs)
  return { siteUrl, port: String(port) }
}

function stopEmbeddedServer() {
  if (!serverProcess || serverProcess.exitCode !== null) return
  const proc = serverProcess
  serverProcess = null
  try {
    proc.kill('SIGTERM')
    setTimeout(() => {
      if (proc.exitCode === null) {
        try {
          proc.kill('SIGKILL')
        } catch {
          // Proceso ya finalizado
        }
      }
    }, 2500).unref()
  } catch {
    // Ignorar error si el proceso ya cerró
  }
}

function buildAppMenu() {
  const template = [
    {
      label: 'WOWMEDIA',
      submenu: [
        {
          label: 'Recargar panel',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.reload(),
        },
        {
          label: 'Abrir carpeta de datos (SQLite y Media)',
          click: () => {
            if (activeContext?.storage?.userDataDir) {
              void shell.openPath(activeContext.storage.userDataDir)
            }
          },
        },
        {
          label: 'Copiar URL local del servidor',
          click: () => {
            if (activeContext?.siteUrl) {
              clipboard.writeText(activeContext.siteUrl)
            }
          },
        },
        { type: 'separator' },
        { label: 'Salir', role: 'quit', accelerator: 'CmdOrCtrl+Q' },
      ],
    },
    {
      label: 'Edición',
      submenu: [
        { label: 'Deshacer', role: 'undo' },
        { label: 'Rehacer', role: 'redo' },
        { type: 'separator' },
        { label: 'Cortar', role: 'cut' },
        { label: 'Copiar', role: 'copy' },
        { label: 'Pegar', role: 'paste' },
        { label: 'Seleccionar todo', role: 'selectAll' },
      ],
    },
    {
      label: 'Vista',
      submenu: [
        { label: 'Acercar', role: 'zoomIn' },
        { label: 'Alejar', role: 'zoomOut' },
        { label: 'Zoom real', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Pantalla completa', role: 'togglefullscreen' },
        { label: 'Herramientas de desarrollo', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Ayuda',
      submenu: [
        {
          label: 'Información del servidor local',
          click: () => {
            if (!activeContext) return
            void dialog.showMessageBox(mainWindow ?? undefined, {
              type: 'info',
              title: 'WOWMEDIA LIVE · Escritorio',
              message: 'Estado del servidor local embebido',
              detail: [
                `URL local: ${activeContext.siteUrl}`,
                `Base SQLite: ${activeContext.storage.dbPath}`,
                `Archivos Media: ${activeContext.storage.mediaDir}`,
                `Registro (log): ${activeContext.storage.logPath}`,
              ].join('\n'),
            })
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createMainWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png')
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1200,
    minHeight: 720,
    title: 'WOWMEDIA LIVE',
    backgroundColor: '#f7f8fa',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  // Permite abrir /obs/... y /ranking/... en ventanas limpias de la app; enlaces externos van al navegador del sistema
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (activeContext?.siteUrl && url.startsWith(activeContext.siteUrl)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1280,
          height: 760,
          autoHideMenuBar: true,
          title: 'WOWMEDIA LIVE',
          icon: fs.existsSync(iconPath) ? iconPath : undefined,
          webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      }
    }

    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  mainWindow = win
  void win.loadFile(path.join(__dirname, 'loading.html'))
  return win
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return

  const storage = prepareUserStorage()
  buildAppMenu()
  const win = createMainWindow()

  try {
    const { siteUrl, port } = await startEmbeddedServer(storage)
    activeContext = { siteUrl, port, storage }
    if (!isQuitting && !win.isDestroyed()) {
      await win.loadURL(siteUrl)
    }
    // Iniciar el worker TikTok una vez el servidor Next.js está listo
    startTikTokWorker(siteUrl, internalToken)
    console.log(`[TikTok] Worker y servidor de control activos`)

    // En modo dev el servidor Next.js ya corría sin WOWMEDIA_ELECTRON_CTRL_PORT.
    // Escribirlo en userData para que el conector lo descubra en la siguiente petición.
    if (process.env.WOWMEDIA_DEV_URL) {
      try {
        const ctrlFile = path.join(app.getPath('userData'), 'ctrl-port.txt')
        fs.writeFileSync(ctrlFile, String(ctrlPort))
      } catch { /* ignorar */ }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox(
      'Error al iniciar WOWMEDIA LIVE',
      `No se pudo iniciar el servidor local.\n\n${message}\n\nRevisa el registro en:\n${storage.logPath}`,
    )
    stopEmbeddedServer()
    app.quit()
  }
})

app.on('before-quit', () => {
  isQuitting = true
  stopTikTokWorker()
  stopEmbeddedServer()
})

app.on('window-all-closed', () => {
  stopEmbeddedServer()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

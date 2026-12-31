import { spawnSync } from 'child_process'
import fs from 'fs'
import https from 'https'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@libsql/client'
import sharp from 'sharp'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')

const standaloneSrc = path.join(projectRoot, '.next', 'standalone')
const staticSrc = path.join(projectRoot, '.next', 'static')
const publicSrc = path.join(projectRoot, 'public')
const seedDbSrc = path.join(projectRoot, 'data', 'wowmedia.db')

const bundleRoot = path.join(projectRoot, 'electron-bundle')
const appStageDir = path.join(bundleRoot, 'app')
const standaloneDest = path.join(bundleRoot, 'standalone')
const seedDestDir = path.join(bundleRoot, 'seed')
const binDestDir = path.join(bundleRoot, 'bin')
const binCacheDir = path.join(projectRoot, 'electron', 'bin-cache')
const assetsDir = path.join(projectRoot, 'electron', 'assets')

/**
 * Construye un archivo ICO válido con múltiples tamaños PNG para el ejecutable e instalador de Windows.
 */
function buildIcoFromPngBuffers(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // Reservado
  header.writeUInt16LE(1, 2) // Tipo: 1 = ICO
  header.writeUInt16LE(entries.length, 4)

  const dirEntries = []
  let offset = 6 + entries.length * 16

  for (const { size, buffer } of entries) {
    const dir = Buffer.alloc(16)
    dir.writeUInt8(size >= 256 ? 0 : size, 0)
    dir.writeUInt8(size >= 256 ? 0 : size, 1)
    dir.writeUInt8(0, 2) // Sin paleta
    dir.writeUInt8(0, 3) // Reservado
    dir.writeUInt16LE(1, 4) // Planos de color
    dir.writeUInt16LE(32, 6) // Bits por píxel
    dir.writeUInt32LE(buffer.length, 8)
    dir.writeUInt32LE(offset, 12)
    dirEntries.push(dir)
    offset += buffer.length
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((entry) => entry.buffer)])
}

export async function generateDesktopIcons() {
  const svgPath = path.join(publicSrc, 'favicon.svg')
  if (!fs.existsSync(svgPath)) {
    throw new Error(`No se encontró el icono base en ${svgPath}`)
  }

  fs.mkdirSync(assetsDir, { recursive: true })
  const svgBuffer = fs.readFileSync(svgPath)

  // Icono PNG principal (512x512) requerido para ventana y empaquetado Linux
  await sharp(svgBuffer, { density: 600 })
    .resize(512, 512)
    .png()
    .toFile(path.join(assetsDir, 'icon.png'))

  // Capas multi-resolución para el .ico de Windows
  const icoSizes = [16, 32, 48, 64, 128, 256]
  const pngEntries = await Promise.all(
    icoSizes.map(async (size) => ({
      size,
      buffer: await sharp(svgBuffer, { density: 600 }).resize(size, size).png().toBuffer(),
    })),
  )

  const icoBuffer = buildIcoFromPngBuffers(pngEntries)
  fs.writeFileSync(path.join(assetsDir, 'icon.ico'), icoBuffer)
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

function downloadBinaryWithRedirects(downloadUrl, destPath, redirectsLeft = 10) {
  return new Promise((resolve, reject) => {
    const tmpPath = `${destPath}.tmp`
    const req = https.get(
      downloadUrl,
      { headers: { 'User-Agent': 'WOWMEDIA-LIVE-Builder' }, timeout: 35000 },
      (res) => {
        const status = res.statusCode || 0
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume()
          if (redirectsLeft <= 0) {
            reject(new Error('Demasiadas redirecciones descargando cloudflared.'))
            return
          }
          const nextUrl = new URL(res.headers.location, downloadUrl).toString()
          downloadBinaryWithRedirects(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject)
          return
        }
        if (status !== 200) {
          res.resume()
          reject(new Error(`Error HTTP ${status} descargando cloudflared.`))
          return
        }

        fs.mkdirSync(path.dirname(destPath), { recursive: true })
        const out = fs.createWriteStream(tmpPath)
        res.pipe(out)
        out.on('finish', () => {
          out.close(() => {
            try {
              if (fs.statSync(tmpPath).size < 1000000) {
                fs.rmSync(tmpPath, { force: true })
                reject(new Error('Binario de cloudflared incompleto.'))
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
    req.on('timeout', () => req.destroy(new Error('Timeout descargando cloudflared.')))
    req.on('error', (err) => {
      fs.rmSync(tmpPath, { force: true })
      reject(err)
    })
  })
}

async function prepareTunnelBinary() {
  fs.mkdirSync(binDestDir, { recursive: true })
  const { exeName, url } = getCloudflaredAssetInfo()
  const cachedPath = path.join(binCacheDir, exeName)
  const userDataAppDir =
    process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'WOWMEDIA LIVE', 'bin', exeName)
      : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'WOWMEDIA LIVE', 'bin', exeName)

  if (!fs.existsSync(cachedPath) || fs.statSync(cachedPath).size < 1000000) {
    if (fs.existsSync(userDataAppDir) && fs.statSync(userDataAppDir).size > 1000000) {
      fs.mkdirSync(binCacheDir, { recursive: true })
      fs.copyFileSync(userDataAppDir, cachedPath)
    } else {
      try {
        console.log(`Descargando ${exeName} para túnel HTTPS de TikTok Studio...`)
        await downloadBinaryWithRedirects(url, cachedPath)
      } catch (err) {
        console.warn(
          `Aviso: no se pudo pre-empaquetar ${exeName} (${err instanceof Error ? err.message : String(err)}). La app lo descargará automáticamente al iniciar con internet.`,
        )
        return
      }
    }
  }

  fs.copyFileSync(cachedPath, path.join(binDestDir, exeName))
}

async function prepareSeedDatabase() {
  fs.mkdirSync(seedDestDir, { recursive: true })
  if (!fs.existsSync(seedDbSrc) || fs.statSync(seedDbSrc).size === 0) return

  const seedDbDest = path.join(seedDestDir, 'wowmedia.db')
  fs.copyFileSync(seedDbSrc, seedDbDest)

  for (const suffix of ['-wal', '-shm']) {
    const sidecarSrc = `${seedDbSrc}${suffix}`
    if (fs.existsSync(sidecarSrc)) {
      fs.copyFileSync(sidecarSrc, `${seedDbDest}${suffix}`)
    }
  }

  const normalized = path.resolve(seedDbDest).replace(/\\/g, '/')
  const client = createClient({ url: `file:${normalized}` })
  try {
    await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    try {
      const stateRow = await client.execute('SELECT data FROM payload_kv WHERE key = ?', [
        'wowmedia:live-state',
      ])
      if (stateRow.rows[0]?.data) {
        const parsed = JSON.parse(String(stateRow.rows[0].data))
        const onePtPool = [
          'Rosa',
          'TikTok',
          'Gatito',
          'Helado',
          'GG',
          'Heart Me',
          'Pesas',
          'Chile',
          'Tenis',
          'Rosa Blanca',
          'Fresa',
          'Balón',
          'Café',
          'Paleta',
          'Estrella',
          'Aplauso',
          'Naranja',
          'Boba',
        ]
        const fixParticipants = (list) => {
          if (!Array.isArray(list)) return []
          const usedActive = new Set()
          let poolIdx = 0
          return list.map((p, idx) => {
            let nextGift = p.gift
            let giftIconUrl = p.giftIconUrl
            if (p.active) {
              const norm = String(nextGift || '').toLowerCase().trim()
              const isOnePt = onePtPool.some((x) => x.toLowerCase() === norm)
              if (!isOnePt || usedActive.has(norm)) {
                while (
                  poolIdx < onePtPool.length &&
                  usedActive.has(onePtPool[poolIdx].toLowerCase())
                ) {
                  poolIdx += 1
                }
                nextGift = onePtPool[poolIdx % onePtPool.length]
                poolIdx += 1
                giftIconUrl = undefined
              }
              usedActive.add(String(nextGift).toLowerCase())
            }
            return {
              ...p,
              gift: nextGift,
              giftIconUrl,
              score: 0,
              wins: 0,
              eliminatedFromGoals: false,
              potatoStatus: p.active && idx === 0 ? 'turno' : 'espera',
            }
          })
        }

        const nextParticipants = fixParticipants(parsed.participants)
        const nextRooms = Array.isArray(parsed.rooms)
          ? parsed.rooms.map((r) => ({ ...r, isLive: false, participants: fixParticipants(r.participants) }))
          : parsed.rooms

        const cleanState = {
          ...parsed,
          version: 1,
          connected: false,
          sessionSeconds: 0,
          totalEventsCount: 0,
          participants: nextParticipants,
          rooms: nextRooms,
          eventScores: {},
          giftEvents: [],
          sessions: [],
          collectionHistory: [],
        }
        await client.execute('UPDATE payload_kv SET data = ? WHERE key = ?', [
          JSON.stringify(cleanState),
          'wowmedia:live-state',
        ])
      }
      await client.execute('DELETE FROM payload_kv WHERE key = ?', ['wowmedia:last-boot-id'])
    } catch {
      // Ignorar si payload_kv aún no existe en la base semilla
    }
    await client.execute('PRAGMA journal_mode = DELETE')
  } finally {
    client.close()
  }

  for (const suffix of ['-wal', '-shm']) {
    fs.rmSync(`${seedDbDest}${suffix}`, { force: true })
  }
}

function cleanRuntimeArtifacts(targetStandaloneDir) {
  for (const dirName of ['data', 'media']) {
    fs.rmSync(path.join(targetStandaloneDir, dirName), { recursive: true, force: true })
  }
}

export function ensureElectronBinary() {
  const pathTxt = path.join(projectRoot, 'node_modules', 'electron', 'path.txt')
  const installScript = path.join(projectRoot, 'node_modules', 'electron', 'install.js')
  if (fs.existsSync(pathTxt) || !fs.existsSync(installScript)) return

  console.log('Descargando binario de Electron...')
  const res = spawnSync(process.execPath, [installScript], {
    cwd: projectRoot,
    stdio: 'inherit',
  })
  if (res.status !== 0) {
    throw new Error(`No se pudo descargar el binario de Electron (código ${res.status}).`)
  }
}

export async function prepareStandaloneBundle() {
  if (!fs.existsSync(path.join(standaloneSrc, 'server.js'))) {
    throw new Error(
      'No existe .next/standalone/server.js. Ejecuta primero "npm run build" para generar la salida standalone.',
    )
  }

  fs.rmSync(bundleRoot, { recursive: true, force: true })
  fs.mkdirSync(standaloneDest, { recursive: true })

  // Desreferenciar enlaces simbólicos de Turbopack para compatibilidad portable entre Linux y Windows
  fs.cpSync(standaloneSrc, standaloneDest, { recursive: true, dereference: true })

  if (fs.existsSync(staticSrc)) {
    const staticDest = path.join(standaloneDest, '.next', 'static')
    fs.mkdirSync(path.dirname(staticDest), { recursive: true })
    fs.cpSync(staticSrc, staticDest, { recursive: true, dereference: true })
  }

  if (fs.existsSync(publicSrc)) {
    fs.cpSync(publicSrc, path.join(standaloneDest, 'public'), {
      recursive: true,
      dereference: true,
    })
  }

  cleanRuntimeArtifacts(standaloneDest)

  // Incluir el worker de TikTok Live en el bundle standalone
  const tikTokWorkerSrc = path.join(projectRoot, 'electron', 'tiktok-worker.mjs')
  if (fs.existsSync(tikTokWorkerSrc)) {
    fs.copyFileSync(tikTokWorkerSrc, path.join(standaloneDest, 'tiktok-worker.mjs'))
  }
  const tikTokWorkerCjs = path.join(projectRoot, 'electron', 'tiktok-worker.cjs')
  if (fs.existsSync(tikTokWorkerCjs)) {
    fs.copyFileSync(tikTokWorkerCjs, path.join(standaloneDest, 'tiktok-worker.cjs'))
  }

  await prepareSeedDatabase()
  await prepareTunnelBinary()

  // Carpeta mínima de aplicación Electron para evitar incluir node_modules raíz dentro de app.asar
  const rootPkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  fs.mkdirSync(appStageDir, { recursive: true })
  fs.cpSync(path.join(projectRoot, 'electron'), path.join(appStageDir, 'electron'), {
    recursive: true,
    dereference: true,
  })
  fs.writeFileSync(
    path.join(appStageDir, 'package.json'),
    JSON.stringify(
      {
        name: 'wowmedia-live',
        productName: 'WOWMEDIA LIVE',
        version: rootPkg.version || '1.0.0',
        description: rootPkg.description || 'WOWMEDIA LIVE Desktop',
        author: rootPkg.author || 'WOWMEDIA',
        main: 'electron/main.cjs',
        desktopName: 'wowmedia-live.desktop',
      },
      null,
      2,
    ),
  )
}

export async function runDesktopPrepare() {
  await generateDesktopIcons()
  await prepareStandaloneBundle()
  console.log('Paquete standalone e iconos de escritorio preparados en electron-bundle/ y electron/assets/.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runDesktopPrepare().catch((error) => {
    console.error('Error preparando el entorno de escritorio:', error)
    process.exit(1)
  })
}

import { spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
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

  fs.mkdirSync(seedDestDir, { recursive: true })
  if (fs.existsSync(seedDbSrc) && fs.statSync(seedDbSrc).size > 0) {
    fs.copyFileSync(seedDbSrc, path.join(seedDestDir, 'wowmedia.db'))
  }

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

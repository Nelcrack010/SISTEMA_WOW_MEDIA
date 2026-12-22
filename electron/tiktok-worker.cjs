/**
 * Wrapper CJS que carga el worker ESM mediante import() dinámico.
 * Necesario porque Electron spawned con ELECTRON_RUN_AS_NODE arranca en modo CJS.
 */
const path = require('path')
const { pathToFileURL } = require('url')

const workerPath = path.join(__dirname, 'tiktok-worker.mjs')
const workerUrl = pathToFileURL(workerPath).href

import(workerUrl).catch((err) => {
  console.error('[TikTok worker] Error al cargar el módulo ESM:', err)
  process.exit(1)
})

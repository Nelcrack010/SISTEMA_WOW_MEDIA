const { contextBridge } = require('electron')

// Expone indicadores mínimos de solo lectura al renderer sin habilitar acceso Node directo
contextBridge.exposeInMainWorld('wowmediaDesktop', {
  isDesktop: true,
  platform: process.platform,
})

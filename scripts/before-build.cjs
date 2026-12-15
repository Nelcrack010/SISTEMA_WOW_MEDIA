/**
 * Evita que electron-builder copie node_modules raíz dentro de app.asar,
 * ya que el servidor Next.js standalone lleva sus dependencias trazadas en resources/standalone.
 */
module.exports = async function beforeBuild() {
  return false
}

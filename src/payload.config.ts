import fs from 'fs'
import path from 'path'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { es as adminLanguage } from '@payloadcms/translations/languages/es'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import { Admins } from './collections/Admins'
import { Folders } from './collections/Folders'
import { Media } from './collections/Media'
import { Tags } from './collections/Tags'
import { Users } from './collections/Users'
import { ensureSeedData } from './lib/seed'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const projectRoot = path.resolve(dirname, '..')

const defaultDbPath = path.resolve(projectRoot, 'data', 'wowmedia.db')
const databaseUrl = process.env.DATABASE_URI || `file:${defaultDbPath}`

// Asegurar que exista el directorio de la base de datos local cuando se usa SQLite en archivo
if (databaseUrl.startsWith('file:')) {
  const filePath = databaseUrl.replace(/^file:/, '')
  const resolvedPath = path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath)
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true })
}

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET || 'wowmedia-local-dev-secret-change-in-production',
  db: sqliteAdapter({
    client: {
      url: databaseUrl,
    },
    migrationDir: path.resolve(dirname, 'migrations'),
    prodMigrations: migrations,
  }),
  editor: lexicalEditor(),
  auth: {
    jwtOrder: ['JWT', 'Bearer', 'cookie'],
  },
  admin: {
    user: Admins.slug,
    constrainWidth: true,
    dashboard: {
      widgets: [],
      defaultLayout: [
        { widgetSlug: 'activity', width: 'full' },
        { widgetSlug: 'collections', width: 'full' },
      ],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  i18n: {
    fallbackLanguage: 'es',
    supportedLanguages: { es: adminLanguage },
  },
  collections: [Admins, Users, Media, Folders, Tags],
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  localization: {
    locales: [{ code: 'en', label: 'English' }],
    fallback: true,
    defaultLocale: 'en',
  },
  plugins: [mcpPlugin({})],
  onInit: async (payload) => {
    try {
      await ensureSeedData(payload)
    } catch (error) {
      payload.logger.warn({ err: error, msg: 'No se pudo ejecutar la siembra inicial en onInit' })
    }
  },
})

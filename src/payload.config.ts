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
  const rawPath = databaseUrl.replace(/^file:/, '')
  const filePath = rawPath.startsWith('///')
    ? process.platform === 'win32'
      ? rawPath.slice(3)
      : rawPath.slice(2)
    : rawPath
  const resolvedPath = path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath)
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true })
}

const baseSqlite = sqliteAdapter({
  client: {
    url: databaseUrl,
  },
  // Habilita modo WAL y espera ante bloqueos para evitar colisiones entre panel, OBS y TikTok Live
  busyTimeout: 5000,
  wal: {
    synchronous: 'NORMAL',
  },
  migrationDir: path.resolve(dirname, 'migrations'),
  prodMigrations: migrations,
})

const safeSqlite: typeof baseSqlite = {
  ...baseSqlite,
  init: (args) => {
    const adapter = baseSqlite.init(args)
    const originalMigrate = adapter.migrate.bind(adapter)
    adapter.migrate = async (migrateArgs) => {
      // Evita que producción quede bloqueada esperando confirmación (y/N) cuando SQLite se creó en modo dev
      try {
        const usersTable = await adapter.client.execute(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='users'",
        )
        const migTable = await adapter.client.execute(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='payload_migrations'",
        )
        if (usersTable.rows.length > 0 && migTable.rows.length > 0) {
          const existingMigs = await adapter.client.execute(
            'SELECT id, name, batch FROM payload_migrations',
          )
          const hasAppliedInitial =
            migrations.length > 0 &&
            existingMigs.rows.some(
              (r) => Number(r.batch) >= 1 && r.name === migrations[0].name,
            )
          const hasDevPush = existingMigs.rows.some((r) => Number(r.batch) === -1)
          const hasOnlyDevPush =
            existingMigs.rows.length > 0 &&
            existingMigs.rows.every((r) => Number(r.batch) === -1)

          if (hasDevPush && hasAppliedInitial) {
            await adapter.client.execute('DELETE FROM payload_migrations WHERE batch = -1')
          } else if (hasOnlyDevPush && migrations.length > 0) {
            await adapter.client.execute({
              sql: 'UPDATE payload_migrations SET name = ?, batch = 1 WHERE batch = -1',
              args: [migrations[0].name],
            })
          }
        }
      } catch {
        // Continuar con el flujo estándar de migraciones si la base está vacía
      }
      return originalMigrate(migrateArgs)
    }
    return adapter
  },
}

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET || 'wowmedia-local-dev-secret-change-in-production',
  db: safeSqlite,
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

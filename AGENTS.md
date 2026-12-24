# WOWMEDIA LIVE

Aplicación Next.js + Payload CMS + Tailwind CSS v4 con base de datos local SQLite (`@payloadcms/db-sqlite`).

## Requisitos y ejecución local

1. Instalar dependencias:
   ```bash
   npm install
   ```
2. (Opcional) Copiar `.env.example` a `.env` y definir `PAYLOAD_SECRET` y `DATABASE_URI`.
   - Si no se define `.env`, se usa SQLite local en `data/wowmedia.db` y un secreto de desarrollo por defecto.
3. Iniciar en desarrollo:
   ```bash
   npm run dev
   ```
4. Build y ejecución en producción:
   ```bash
   npm run build
   npm run start
   ```

## Cuentas iniciales

Al inicializar Payload (`onInit`), [seed.ts](src/lib/seed.ts) crea automáticamente si no existen:
- App (`/`, colección `users`):
  - `admin` / `Wowmedia2026!` (`administrador`)
  - `operador` / `Operador2026!` (`operador`)
- Panel CMS (`/admin`, colección `admins`):
  - `admin@wowmedia.live` / `Wowmedia2026!`

## Estructura principal

- `src/app/(frontend)/` — Interfaz principal, login y panel de operaciones.
- `src/app/(payload)/` — Rutas de administración y API de Payload CMS.
- `src/collections/` — Colecciones (`Admins`, `Users`, `Media`, `Folders`, `Tags`).
- `src/lib/app-auth.ts` — Autenticación de usuarios de la app y manejo de cookie `app-session`.
- `src/lib/seed.ts` — Siembra inicial idempotente de usuarios y administrador.
- `src/migrations/` — Migraciones SQLite para entornos de producción.
- `src/payload.config.ts` — Configuración estándar de Payload (`buildConfig` + `sqliteAdapter`).
- `electron/` — Proceso principal (`main.cjs`), preload (`preload.cjs`) y recursos de escritorio.
- `scripts/` — Scripts multiplataforma para preparar iconos, paquete `standalone` y empaquetado Electron.

## Aplicación de escritorio (Electron + servidor Next.js local)

La aplicación puede ejecutarse y empaquetarse como programa de escritorio sin servidor externo:

- **Desarrollo con Electron:**
  ```bash
  npm run desktop:dev
  ```
- **Vista previa empaquetada (`standalone`):**
  ```bash
  npm run desktop:preview
  ```
- **Generar instaladores Linux (`AppImage` y `.deb` en `dist-desktop/`):**
  ```bash
  npm run desktop:build:linux
  ```
- **Generar instalador Windows (`NSIS` y portable `.exe` en `dist-desktop/`, ejecutar en Windows):**
  ```bash
  npm run desktop:build:win
  ```

El servidor embebido escucha localmente en `http://127.0.0.1:38450` (compatible con Browser Source de OBS en la misma PC) y guarda la base SQLite (`wowmedia.db`), archivos de `media/` y registros en la carpeta de datos del usuario (`app.getPath('userData')`), copiando `data/wowmedia.db` la primera vez si existe.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

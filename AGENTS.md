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

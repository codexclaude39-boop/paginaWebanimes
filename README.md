# AnimeArena

Plataforma web multijugador de trivia de anime: salas de hasta 10 jugadores en tiempo real, 10 modos de juego, rango competitivo con MMR, niveles de experiencia, rachas diarias, estadísticas, rankings y panel de administración con generación de preguntas verificada por IA.

La arquitectura y el modelo de datos están en [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Estructura

| Carpeta | Contenido |
|---|---|
| `packages/shared` | Tipos, constantes (modos, dificultades, rangos) y reglas compartidas por cliente y servidor |
| `apps/server` | API REST (Express 5) + Socket.IO, PostgreSQL, motor de partidas autoritativo, worker de IA |
| `apps/web` | Cliente React 19 + Vite + Tailwind |
| `db/migrations` | Migraciones SQL |

## Requisitos

- [Node.js 22+](https://nodejs.org)
- PostgreSQL 16. La forma más sencilla es [Docker Desktop](https://www.docker.com/products/docker-desktop/), que la arranca con un comando. También sirve una instalación normal de PostgreSQL (incluye la extensión `pg_trgm`).

## Puesta en marcha (Windows, macOS o Linux)

```bash
git clone -b claude/wonderful-pascal-cgvaq1 https://github.com/codexclaude39-boop/paginaWebanimes.git
```

```bash
cd paginaWebanimes
```

```bash
docker compose up -d
```

```bash
npm install
```

```bash
npm run setup
```

```bash
npm run dev
```

Abre **http://localhost:5173**.

- `docker compose up -d` arranca PostgreSQL con el usuario y la base de datos que espera la configuración por defecto (`anime`/`anime`, base `animearena`). Los datos se conservan entre reinicios.
- `npm run setup` crea `apps/server/.env` (si no existe), comprueba la conexión, aplica las migraciones y carga el catálogo verificado (10 animes, 366 preguntas con su fuente). Se puede repetir sin duplicar nada.
- `npm run dev` arranca el servidor (puerto 4000) y el cliente (puerto 5173). Se detiene con Ctrl+C.
- Sin SMTP configurado, los enlaces de verificación y recuperación se imprimen en la consola del servidor.
- Para tener una cuenta de administrador, escribe tu email en `ADMIN_EMAILS` de `apps/server/.env` **antes** de registrarla y reinicia `npm run dev`.

**Sin Docker:** instala PostgreSQL 16, crea el usuario y la base de datos y ajusta `DATABASE_URL` en `apps/server/.env` si usas otros datos:

```sql
CREATE USER anime WITH PASSWORD 'anime';
CREATE DATABASE animearena OWNER anime;
```

### Producción

```bash
npm run build
```

```bash
NODE_ENV=production npm start
```

El servidor sirve también el cliente compilado (`apps/web/dist`). Coloca un proxy HTTPS delante: la cookie de sesión es `Secure` en producción.

## Pruebas

```bash
npm test
```

69 pruebas de servidor (unitarias, autenticación y perfil, partidas multijugador con sockets reales para los 10 modos, administración) contra la base de datos `TEST_DATABASE_URL`, que se borra en cada ejecución.

```bash
npm run test:e2e
```

Prueba de extremo a extremo con Chromium: levanta el servidor real sobre la base `E2E_DATABASE_URL` (por defecto `animearena_e2e`, **se borra**), registra un jugador en escritorio y otro en un móvil emulado, juega partidas completas entre ambos y recorre todas las pantallas comprobando errores de JavaScript, respuestas 5xx y desbordamiento horizontal. `E2E_MODES` admite una lista de modos (`E2E_MODES=general,tower,connections`). Las capturas quedan en `apps/web/e2e/screens/`.

## Contenido y derechos

Las preguntas se escriben a partir de las obras y llevan su fuente (obra, arco, capítulo). El contenido exclusivo del manga está marcado y solo aparece si la sala lo activa. No se usan imágenes oficiales: los avatares y portadas por defecto son ilustraciones vectoriales propias, y la galería solo admite imágenes subidas por administradores con licencia o autorización declarada.

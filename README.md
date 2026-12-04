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

- Node.js 22+
- PostgreSQL 16 con la extensión `pg_trgm` (detección de duplicados)

## Puesta en marcha

```bash
npm install
```

```bash
createdb animearena
```

```bash
cp apps/server/.env.example apps/server/.env
```

```bash
npm run seed
```

`seed` aplica las migraciones e inserta el catálogo verificado (10 animes, 366 preguntas con su fuente). Se puede ejecutar varias veces: no duplica nada.

```bash
npm run dev
```

Servidor en `http://localhost:4000` y cliente en `http://localhost:5173`. Sin SMTP configurado, los enlaces de verificación y recuperación se imprimen en la consola del servidor. Para tener una cuenta de administrador, añade su email a `ADMIN_EMAILS` antes de registrarla.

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

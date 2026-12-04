# AnimeArena — Arquitectura y modelo de datos

> Documento de la Fase 1. Se escribió antes del código y se actualiza con él.

## 1. Tecnologías elegidas

| Capa | Tecnología | Motivo |
|---|---|---|
| Frontend | React 18 + Vite + TypeScript | SPA rápida; el juego es en tiempo real y no necesita SSR. |
| Estilos | Tailwind CSS + framer-motion | Tema oscuro propio; `layout` de framer-motion anima los cambios de posición del ranking. |
| Backend | Node.js 22 + Express + TypeScript | Mismo lenguaje que el frontend; tipos compartidos (`packages/shared`). |
| Tiempo real | Socket.IO 4 | Reconexión automática, salas, ACKs (protección contra respuestas duplicadas). |
| Base de datos | PostgreSQL 16 (`pg`, migraciones SQL) | Relacional, transacciones para el cierre de partida, `pg_trgm` para similitud de preguntas, `citext` para emails/usuarios. |
| Autenticación | Sesiones opacas en cookie `httpOnly` + `SameSite=Lax`, contraseñas con `scrypt` (crypto nativo) | Sin JWT en `localStorage` (XSS); la sesión se puede revocar en BD. |
| IA | Anthropic Claude (`@anthropic-ai/sdk`, salida estructurada con Zod) | Generación + pase de verificación independiente; worker en segundo plano. |
| Imágenes | `multer` (memoria, límite de tamaño) + `sharp` (reencode a WebP, sin metadatos) | Las imágenes subidas se reprocesan siempre: no se sirve nunca el fichero original. Almacenamiento local detrás de una interfaz (`StorageDriver`) sustituible por S3. |
| Email | `nodemailer` (SMTP configurable). Sin SMTP en desarrollo, los enlaces se escriben en el log del servidor. |
| Tests | Vitest (unidad + integración con Postgres real y clientes Socket.IO) y Playwright (E2E escritorio y móvil). |

## 2. Estructura del repositorio

```
apps/server     API REST + Socket.IO + worker IA
  src/modules/
    auth/         registro, login, sesiones, verificación, recuperación
    users/        perfiles, avatares, portada, amigos, cosméticos
    progression/  XP/nivel, MMR/rango, rachas diarias, logros
    questions/    catálogo, selector antirrepetición, similitud
    ai/           generador y verificador (Claude), reposición de inventario
    rooms/        salas, lobby, matchmaking, códigos de invitación
    game/         motor de partida (timers, fases), 10 modos, puntuación
    stats/        estadísticas, historial, rankings
    admin/        panel de administración
apps/web        SPA React
packages/shared tipos, constantes (modos, dificultades, rangos), eventos socket
db/migrations   SQL versionado
db/seed         contenido verificado (animes, personajes, preguntas)
```

## 3. Autoridad del servidor

El servidor es la única fuente de verdad. El cliente sólo envía **intenciones** (`room:answer {roundId, optionId}`) y muestra **estado** recibido.

- La respuesta correcta vive sólo en memoria del servidor y en BD; el payload de pregunta enviado al cliente no la contiene. Se revela en el evento `game:reveal` cuando la ronda está cerrada.
- El temporizador es un `deadline` absoluto en milisegundos del servidor. El cliente calcula el desfase con el reloj del servidor (`serverNow` en cada evento) sólo para pintar la barra. Las respuestas se aceptan si llegan antes del `deadline` + 250 ms de gracia de red; el tiempo de respuesta se mide en el servidor.
- Puntos, posiciones, ganador, XP, MMR y rachas se calculan en el servidor y se persisten en una transacción al cerrar la partida.

## 4. Ciclo de una partida

```
LOBBY ──host:start──▶ COUNTDOWN(3s) ──▶ QUESTION ──(todos respondieron | deadline)──▶ REVEAL(4s)
   ▲                                       ▲                                              │
   │                                       └──────── siguiente (host o 12s) ◀── LEADERBOARD
   └──── "jugar otra vez" ◀── FINISHED (podio, XP, MMR, racha) ◀── última ronda ──────────┘
```

- **QUESTION**: misma pregunta, mismas 4 opciones y mismo orden para todos (el barajado se hace una vez en el servidor). Una respuesta por jugador y ronda (comprobación en memoria + `UNIQUE(match_id, round_no, user_id)` en BD). No se puede cambiar.
- La ronda se cierra cuando han respondido **todos los jugadores conectados y no eliminados** o se agota el tiempo. Un jugador desconectado no bloquea la partida.
- **REVEAL**: respuesta correcta + explicación + quién acertó.
- **LEADERBOARD** (obligatorio tras cada pregunta): posición, posición anterior, puntos de la ronda, total, tiempo, acierto/fallo.

### Desconexiones
- Socket.IO reconecta solo; al reconectar, el cliente emite `room:rejoin` y recibe una instantánea completa (`room:state`) con la fase y el deadline actuales.
- Un jugador desconectado más de 90 s durante una partida pasa a **abandono**: deja de contar, y en partidas clasificatorias recibe el último puesto (pérdida de MMR), sin XP ni racha.
- Si el anfitrión se va, el anfitrión pasa al siguiente jugador conectado. Una sala vacía se destruye.

## 5. Modos de juego

| # | Modo | Tipo de pregunta | Mecánica |
|---|---|---|---|
| 1 | Adivina el personaje | `mcq` con `clues[]` | El servidor revela pistas progresivas cada ¼ del tiempo; menos pistas vistas al responder ⇒ más puntos. |
| 2 | Conocimiento general | `mcq` | Clásico. |
| 3 | Torre de personajes | `mcq` (categorías de personajes) | Pisos de dificultad creciente; cada acierto sube un piso (multiplicador por piso); fallo ⇒ caes al último rellano (cada 3 pisos). |
| 4 | Batalla de personajes | `mcq` (habilidades/personajes) | Cada jugador tiene 100 PV. Acertar ataca: el daño (según rapidez) se reparte entre los que fallaron; 3 aciertos seguidos cargan el especial (daño doble). 0 PV ⇒ KO (espectador). |
| 5 | Supervivencia | `mcq` | 3 vidas; fallar o no responder quita una; racha multiplica; dificultad sube cada 25 % de la partida; termina cuando todos caen o se acaban las preguntas. |
| 6 | Orden cronológico | `order` (4 sucesos) | Se ordenan 4 elementos; puntos parciales por posición correcta. |
| 7 | ¿Quién dijo eso? | `mcq` categoría `quote` | Frases breves o paráfrasis + contexto; nunca diálogos extensos. |
| 8 | ¿De qué anime es? | `mcq` categoría `which_anime` | Pistas; las opciones son títulos de anime. |
| 9 | Verdadero o falso | `tf` (afirmaciones) | El servidor combina dos afirmaciones ⇒ 4 opciones: «Ambas verdaderas», «Sólo la 1», «Sólo la 2», «Ninguna». |
| 10 | Conexiones | `match` (4 parejas) + `mcq` categoría `connection` | Relacionar 4 elementos con 4 parejas; puntos parciales por pareja. |

## 6. Puntuación (servidor)

```
base        = 600 × multDificultad          (fácil 1 · normal 1.25 · difícil 1.6 · experto 2)
rapidez     = 400 × multDificultad × (tiempoRestante / tiempoTotal)^1.5 × 0.5   (máx. 200: ≤ 25 % del total)
racha       = +8 % por acierto consecutivo (máx. +40 %)
puntos      = (base + rapidez) × (1 + racha) × factorModo     — 0 si falla
```
El conocimiento (base) pesa siempre ≥ 75 % de una respuesta perfecta. `factorModo`: pistas vistas (1, 0.8, 0.6, 0.45), piso de la torre, fracción parcial en orden/conexiones, etc.

## 7. Progresión

- **Nivel (permanente)**: XP por partida = participación (40) + 12 × aciertos × multDificultad + bonificación por puesto + victoria (60) + logros. XP necesaria para el nivel *n* → *n+1*: `100 + 50·(n−1)` acumulativa.
- **MMR / Rango**: Elo multijugador por parejas. Cada par (i, j) se trata como un duelo según el puesto final; `ΔRᵢ = K/(N−1) · Σⱼ (Sᵢⱼ − Eᵢⱼ)`, con `K = 48` en las 10 primeras partidas clasificatorias y `32` después. Ganar a rivales con más MMR da más; perder contra iguales o mejores resta; jugar mucho sin buenos resultados no sube (la suma esperada es 0). Sólo en salas **clasificatorias** (públicas, ≥ 2 jugadores).
  - Bronce < 1000 ≤ Plata < 1200 ≤ Oro < 1400 ≤ Platino < 1600 ≤ Diamante < 1800 ≤ Maestro < 2000 ≤ Leyenda. Cada rango hasta Maestro tiene divisiones III-II-I. MMR inicial 900.
- **Racha diaria**: se calcula con la fecha local del usuario según la zona horaria IANA de su cuenta, usando el reloj del servidor (el reloj del dispositivo no interviene). Cambiar de zona horaria sólo se permite una vez cada 30 días. Hitos 3/7/14/30/60/100 desbloquean cosméticos.

## 8. Antirrepetición y selección

1. Historial por sala (todas las partidas de la misma sala).
2. Historial por usuario (`user_question_history`).
3. Uso global (`times_used`, `last_used_at`).
4. Duplicados exactos: `normalized_hash` único.
5. Similitud: `pg_trgm` (`similarity()` > 0.55) sobre el enunciado normalizado al dar de alta/aprobar; y en una partida no se repite el mismo `fact_key`.
6. Enfriamiento: una pregunta vista por un jugador en los últimos 14 días pesa ×0.05.
7. Selección aleatoria ponderada (Efraimidis-Spirakis) con equilibrio por anime.
8. Preferencia por preguntas nunca vistas por nadie de la sala (×3).

Las preguntas se eligen todas al empezar la partida desde el catálogo (instantáneo). La IA nunca está en el camino crítico: un worker revisa el inventario por (anime, tipo, dificultad) y genera candidatas que pasan por validación estructural, verificación con un segundo pase del modelo, detección de duplicados y **aprobación en el panel de administración** antes de entrar al catálogo.

## 9. Modelo de datos (resumen)

Ver `db/migrations/001_init.sql` para el esquema completo.

- `users` (id uuid, email citext único, username citext único, password_hash, role, email_verified_at, timezone, timezone_changed_at, avatar_url, cover_url, bio, favorite_anime_id, favorite_character, title_id, frame_id, xp, level, mmr, ranked_games, current_streak, best_streak, last_active_day, best_answer_streak, banned_at, created_at)
- `sessions` (token_hash, user_id, expires_at, user_agent, ip) · `email_tokens` (kind verify|reset, token_hash, expires_at, used_at)
- `animes` (slug, title, description sin spoilers, color, cover_url, aired_info, active) · `characters` (anime_id, name, aliases)
- `questions` (type mcq|tf|order|match, prompt, options jsonb, correct_option_id, payload jsonb, explanation, anime_id, category, difficulty, modes text[], source anime|manga, arc, episode, chapter, verification_source, fact_key, normalized_hash, status pending|approved|rejected, origin seed|ai|admin, times_used, times_correct, times_answered, last_used_at, created_by, created_at)
- `question_characters` (question_id, character_id)
- `ai_generation_jobs` (parámetros, estado, error, tokens) 
- `rooms` (code, host_id, visibility, ranked, config jsonb, status) · `matches` (room_id, config jsonb, mode, difficulty, ranked, started_at, ended_at, status) · `match_players` (match_id, user_id, final_position, score, correct, answered, avg_ms, abandoned, mmr_before/after, xp_gained, result win|loss|draw) · `match_rounds` (match_id, round_no, question_id, payload_shown jsonb) · `match_answers` (match_id, round_no, user_id, answer jsonb, correct, points, ms; UNIQUE)
- `user_question_history` (user_id, question_id, last_seen_at, times_seen, last_correct)
- `daily_activity` (user_id, day date, games) · `mmr_history` (user_id, match_id, mmr_before, mmr_after)
- `user_mode_stats`, `user_anime_stats`, `user_difficulty_stats`, `user_category_stats` (agregados actualizados al cerrar partida)
- `cosmetics` (kind avatar|frame|badge|title|cover, key, name, asset_url, unlock_rule) · `user_cosmetics` · `achievements` / `user_achievements`
- `gallery_images` (url, kind avatar|cover, license, attribution, uploaded_by, approved)
- `friendships` (requester_id, addressee_id, status)
- `settings` (clave/valor: temporizadores, etc.) · `error_logs`

## 10. Seguridad

- `scrypt` (N=16384, r=8, p=1, sal de 16 bytes) y comparación en tiempo constante.
- Cookies `httpOnly`, `SameSite=Lax`, `Secure` en producción; sesión de 30 días renovable; token guardado como SHA-256.
- CSRF: `SameSite` + cabecera obligatoria `X-Requested-With` en peticiones que modifican estado + `Origin` comprobado.
- Validación con Zod de todas las entradas REST y de socket.
- `helmet`, límites de peticiones por IP (login/registro/recuperación más estrictos), límite de eventos por socket.
- Las claves de API (Anthropic, SMTP) sólo en variables de entorno del servidor.
- Las imágenes se validan por contenido (sharp), se limitan a 3 MB y 4096 px, se reencodean a WebP sin EXIF.
- Las respuestas de "olvidé mi contraseña" no revelan si el email existe.
- Errores: manejador central, log en `error_logs`, nunca se envía la pila al cliente.

## 11. Escalado

Una sala vive en un único proceso (estado en memoria + persistencia de resultados). Para escalar horizontalmente: varios procesos detrás de un balanceador con *sticky sessions*, `@socket.io/redis-adapter` para difusión y un registro `room_code → nodo` en Redis. Con 10 jugadores por sala, un proceso de Node gestiona miles de salas simultáneas.

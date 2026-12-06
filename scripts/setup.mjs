// Prepara el proyecto para usarlo en local: crea apps/server/.env si no existe,
// comprueba la conexión a PostgreSQL y aplica migraciones + catálogo de preguntas.
//   npm run setup
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = path.join(root, 'apps/server');
const envFile = path.join(server, '.env');

if (!fs.existsSync(envFile)) {
  fs.copyFileSync(path.join(server, '.env.example'), envFile);
  console.log('✔ Creado apps/server/.env a partir de .env.example');
} else console.log('✔ apps/server/.env ya existe (no se modifica)');

const env = Object.fromEntries(
  fs.readFileSync(envFile, 'utf8').split(/\r?\n/).filter((l) => /^\s*[A-Z_]+=/.test(l)).map((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }),
);
const url = env.DATABASE_URL || 'postgres://anime:anime@localhost:5432/animearena';

const require = createRequire(path.join(server, 'package.json'));
const { Client } = require('pg');
let ok = false;
for (let i = 0; i < 20 && !ok; i++) {
  const c = new Client({ connectionString: url });
  try {
    await c.connect();
    await c.end();
    ok = true;
  } catch (e) {
    if (i === 0) console.log(`… esperando a PostgreSQL en ${url.replace(/:[^:@/]+@/, ':****@')} (${e.code ?? e.message})`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}
if (!ok) {
  console.error(`\n✗ No se puede conectar a PostgreSQL (${url.replace(/:[^:@/]+@/, ':****@')}).
  · Con Docker:  docker compose up -d   (y vuelve a ejecutar npm run setup)
  · Sin Docker:  instala PostgreSQL 16, crea el usuario y la base de datos de DATABASE_URL
                 o cambia DATABASE_URL en apps/server/.env`);
  process.exit(1);
}
console.log('✔ Conexión a PostgreSQL correcta');
execSync('npm run seed -w @animearena/server', { cwd: root, stdio: 'inherit' });
console.log(`\n✔ Todo listo. Arranca la web con:\n\n    npm run dev\n\n  y abre http://localhost:5173
  (para ser administrador, pon tu email en ADMIN_EMAILS de apps/server/.env antes de registrarte)`);

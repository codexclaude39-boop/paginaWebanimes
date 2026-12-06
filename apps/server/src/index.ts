import { config } from './config.js';
import { pool } from './lib/db.js';
import { logError } from './lib/errors.js';
import { createServer } from './app.js';
import { migrate } from './scripts/migrate.js';
import { syncCatalog } from './modules/progression/cosmetics.js';
import { startAiWorker, stopAiWorker } from './modules/ai/generator.js';
import { registry } from './modules/rooms/registry.js';

async function main() {
  await migrate();
  await syncCatalog();
  // rooms live in memory: anything left "open" from a previous process is closed
  await pool.query(`UPDATE rooms SET status = 'closed', closed_at = now() WHERE status <> 'closed'`);
  await pool.query(`UPDATE matches SET status = 'aborted', ended_at = now() WHERE status = 'playing'`);
  const { server } = createServer();
  server.listen(config.port, () => console.log(`🎮 AnimeArena escuchando en http://localhost:${config.port}`));
  startAiWorker();

  const shutdown = async () => {
    stopAiWorker();
    registry.closeAll();
    server.close();
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (e) => void logError('unhandledRejection', e));
}

main().catch((e) => {
  const code = e?.code ?? e?.errors?.[0]?.code;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === '28P01' || code === '3D000') {
    const where = config.databaseUrl.replace(/:[^:@/]+@/, ':****@');
    const why = code === '28P01' ? 'usuario o contraseña incorrectos' : code === '3D000' ? 'la base de datos no existe' : 'PostgreSQL no responde';
    console.error(`\n✗ No se puede conectar a la base de datos (${why}): ${where}
  · Con Docker: ejecuta «docker compose up -d» en la carpeta del proyecto.
  · Sin Docker: arranca PostgreSQL o corrige DATABASE_URL en apps/server/.env.
  Después: npm run setup\n`);
  } else console.error(e);
  process.exit(1);
});

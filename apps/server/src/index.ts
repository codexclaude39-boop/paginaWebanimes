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
  console.error(e);
  process.exit(1);
});

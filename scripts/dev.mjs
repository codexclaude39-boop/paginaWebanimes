// Arranca servidor (puerto 4000) y cliente Vite (puerto 5173) a la vez, en Windows, macOS y Linux.
import { spawn } from 'node:child_process';

const procs = [
  ['servidor', ['run', 'dev', '-w', '@animearena/server']],
  ['web', ['run', 'dev', '-w', '@animearena/web']],
].map(([name, args]) => {
  const p = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const out = (d) => process.stdout.write(d.toString().replace(/^(?=.)/gm, `[${name}] `));
  p.stdout.on('data', out);
  p.stderr.on('data', out);
  p.on('exit', (code) => {
    console.log(`[${name}] terminado (${code ?? 'señal'})`);
    stop();
  });
  return p;
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const p of procs) if (p.exitCode == null) p.kill();
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

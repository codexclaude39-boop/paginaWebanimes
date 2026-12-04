// End-to-end check of the real app: real server + real Postgres + built web client,
// driven by Chromium on a desktop and a phone viewport.
//
//   E2E_DATABASE_URL=postgres://anime:anime@localhost:5432/animearena_e2e npm run test:e2e
//
// The database named in E2E_DATABASE_URL is WIPED. Set E2E_MODES to a comma list of
// modes to play (default: general). Screenshots go to e2e/screens/.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '..');
const server = path.resolve(web, '../server');
const shots = path.join(here, 'screens');
fs.mkdirSync(shots, { recursive: true });

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://anime:anime@localhost:5432/animearena_e2e';
const PORT = Number(process.env.E2E_PORT ?? 4100);
const BASE = `http://127.0.0.1:${PORT}`;
const MODES = (process.env.E2E_MODES ?? 'general').split(',').map((s) => s.trim()).filter(Boolean);
const SKIP_BUILD = process.env.E2E_SKIP_BUILD === '1';

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  ✓ ${msg}`);
  else {
    console.log(`  ✗ ${msg}`);
    failures.push(msg);
  }
};

function sh(cmd, cwd, env = {}) {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
}

async function waitHttp(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`server did not start: ${url}`);
}

/** Collects page errors, console errors and 5xx responses for a page. */
function watch(page, label) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`[${label}] console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => problems.push(`[${label}] request failed: ${r.method()} ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`[${label}] HTTP ${r.status()} ${r.url()}`);
  });
  page.__problems = problems;
  return problems;
}

async function register(page, email, username, password) {
  await page.goto(`${BASE}/registro`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Nombre de usuario').fill(username);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByLabel('Repite la contraseña').fill(password);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.waitForURL(/\/jugar/, { waitUntil: 'commit', timeout: 15_000 }).catch(async (e) => {
    throw new Error(`registro de ${username} falló (${page.__problems?.join(' | ')}): ${(await page.locator('body').innerText()).slice(0, 400)}`);
  });
}

/** Answers the current question with whatever the UI offers. */
async function answer(page, rnd) {
  const opts = page.getByTestId('option');
  const order = page.getByTestId('order-item');
  const left = page.getByTestId('match-left');
  await page.waitForFunction(
    () => document.querySelector('[data-testid=option],[data-testid=order-item],[data-testid=match-left]'),
    null,
    { timeout: 20_000 },
  );
  if (await opts.count()) {
    const n = await opts.count();
    await opts.nth(rnd % n).click();
  } else if (await order.count()) {
    const n = await order.count();
    for (let i = 0; i < n; i++) await order.nth((i + rnd) % n).click();
    await page.getByTestId('submit-order').click();
  } else if (await left.count()) {
    const n = await left.count();
    const right = page.getByTestId('match-right');
    for (let i = 0; i < n; i++) {
      await left.nth(i).click();
      await right.nth((i + rnd) % n).click();
    }
    await page.getByTestId('submit-match').click();
  }
}

async function playMatch(host, guest, mode, idx) {
  console.log(`\n▶ Modo ${mode}`);
  await host.goto(`${BASE}/jugar`);
  const modes = [...fs.readFileSync(path.resolve(web, '../../packages/shared/src/constants.ts'), 'utf8').match(/GAME_MODES = \[([^\]]*)\]/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const mi = modes.indexOf(mode);
  if (mi < 0) throw new Error(`modo desconocido: ${mode} (disponibles: ${modes.join(', ')})`);
  await host.locator('button[aria-pressed]').nth(mi).click();
  await host.getByRole('button', { name: 'Siguiente: animes →' }).click();
  await host.getByRole('button', { name: 'Todos' }).click();
  await host.getByRole('button', { name: 'Siguiente →' }).click();
  await host.getByRole('button', { name: '5', exact: true }).click();
  await host.getByRole('button', { name: 'Crear sala' }).click();
  await host.waitForURL(/\/sala\//);
  const code = (await host.getByTestId('room-code').innerText()).trim();
  check(/^[A-Z0-9]{4,8}$/.test(code), `sala creada con código ${code}`);

  await guest.goto(`${BASE}/sala/${code}`);
  await guest.getByTestId('ready-button').waitFor();
  await host.waitForFunction(() => document.querySelectorAll('[data-testid=lobby-player]').length === 2, null, { timeout: 10_000 });
  check(true, 'el invitado (móvil) aparece en el lobby del anfitrión');
  if (idx === 0) {
    await host.screenshot({ path: path.join(shots, 'lobby-desktop.png') });
    await guest.screenshot({ path: path.join(shots, 'lobby-mobile.png') });
  }
  await guest.getByTestId('ready-button').click();
  const start = host.getByTestId('start-button');
  await host.waitForFunction(() => !document.querySelector('[data-testid=start-button]')?.hasAttribute('disabled'), null, { timeout: 10_000 });
  await start.click();

  let rounds = 0;
  let leaderboards = 0;
  for (let r = 0; r < 40; r++) {
    // next phase: a question or the final results
    const which = await Promise.race([
      host.getByTestId('question-prompt').waitFor({ timeout: 40_000 }).then(() => 'q'),
      host.getByTestId('final-results').waitFor({ timeout: 40_000 }).then(() => 'end'),
    ]);
    if (which === 'end') break;
    rounds++;
    const [ph, pg] = [await host.getByTestId('question-prompt').innerText(), await guest.getByTestId('question-prompt').innerText().catch(() => '')];
    check(ph === pg, `ronda ${rounds}: ambos ven la misma pregunta`);
    if (idx === 0 && rounds === 1) {
      await host.screenshot({ path: path.join(shots, 'question-desktop.png') });
      await guest.screenshot({ path: path.join(shots, 'question-mobile.png') });
    }
    await Promise.all([answer(host, r), answer(guest, r + 1)]);
    const lockedOrDone = await host
      .waitForFunction(() => document.querySelector('[data-testid=answer-locked],[data-testid=reveal-result],[data-testid=round-leaderboard]'), null, { timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    check(lockedOrDone, `ronda ${rounds}: respuesta bloqueada tras enviarla`);
    await host.getByTestId('reveal-result').waitFor({ timeout: 30_000 }).catch(() => {});
    if (idx === 0 && rounds === 1) await guest.screenshot({ path: path.join(shots, 'reveal-mobile.png') });
    await Promise.all([host.getByTestId('round-leaderboard').waitFor({ timeout: 30_000 }), guest.getByTestId('round-leaderboard').waitFor({ timeout: 30_000 })]);
    leaderboards++;
    const rows = await host.getByTestId('leaderboard-row').count();
    check(rows === 2, `ronda ${rounds}: clasificación intermedia con ${rows} jugadores en ambos dispositivos`);
    if (idx === 0 && rounds === 1) {
      await host.screenshot({ path: path.join(shots, 'leaderboard-desktop.png') });
      await guest.screenshot({ path: path.join(shots, 'leaderboard-mobile.png') });
    }
    // host advances (button exists only for the host)
    await host.getByRole('button', { name: /Siguiente →|Ver resultados/ }).click({ timeout: 5000 }).catch(() => {});
  }
  await Promise.all([host.getByTestId('final-results').waitFor({ timeout: 40_000 }), guest.getByTestId('final-results').waitFor({ timeout: 40_000 })]);
  check(rounds > 0 && leaderboards === rounds, `${rounds} rondas jugadas, ${leaderboards} clasificaciones intermedias`);
  check((await host.getByTestId('final-row').count()) === 2, 'resultados finales con los 2 jugadores');
  if (idx === 0) {
    await host.waitForTimeout(1500); // podium entrance animation
    await host.screenshot({ path: path.join(shots, 'final-desktop.png'), fullPage: true });
    await guest.screenshot({ path: path.join(shots, 'final-mobile.png'), fullPage: true });
  }
  return code;
}

async function visit(page, url, name, expectText) {
  await page.goto(`${BASE}${url}`);
  await page.waitForLoadState('networkidle');
  if (expectText) {
    const ok = await page.getByText(expectText).filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    check(ok, `${name}: muestra «${expectText}»`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, `${name}: sin desbordamiento horizontal (${overflow}px)`);
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
}

async function main() {
  console.log('• Preparando base de datos e2e');
  const dbName = new URL(DB).pathname.slice(1);
  try {
    execSync(`psql "${DB.replace(/\/[^/]+$/, '/postgres')}" -c "CREATE DATABASE ${dbName}"`, { stdio: 'ignore' });
  } catch {}
  execSync(`psql "${DB}" -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"`, { stdio: 'inherit' });
  sh('npx tsx src/scripts/seed.ts', server, { DATABASE_URL: DB });
  if (!SKIP_BUILD) sh('npx vite build', web);

  const env = {
    ...process.env,
    NODE_ENV: 'development',
    DATABASE_URL: DB,
    PORT: String(PORT),
    APP_ORIGIN: BASE,
    ALLOWED_ORIGINS: BASE,
    ADMIN_EMAILS: 'host@e2e.test',
    AI_ENABLED: 'false',
    UPLOAD_DIR: path.join(here, '.uploads'),
  };
  if (await fetch(`${BASE}/api/health`).then(() => true, () => false)) throw new Error(`el puerto ${PORT} ya está ocupado: detén ese proceso o usa E2E_PORT`);
  const srv = spawn('npx', ['tsx', 'src/index.ts'], { cwd: server, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const stopServer = () => {
    try {
      process.kill(-srv.pid, 'SIGTERM');
    } catch {}
  };
  process.on('exit', stopServer);
  let log = '';
  srv.stdout.on('data', (d) => (log += d));
  srv.stderr.on('data', (d) => (log += d));
  const browser = await chromium.launch();
  try {
    await waitHttp(`${BASE}/api/health`);
    const desk = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    const phone = await browser.newContext({ ...devices['iPhone 13'] });
    const host = await desk.newPage();
    const guest = await phone.newPage();
    const problems = [];
    const hp = watch(host, 'desktop');
    const gp = watch(guest, 'mobile');

    console.log('\n▶ Registro');
    await register(host, 'host@e2e.test', 'HostDesk', 'clave1234');
    check(true, 'registro en escritorio');
    await register(guest, 'guest@e2e.test', 'GuestPhone', 'clave1234');
    check(true, 'registro en móvil');

    for (let i = 0; i < MODES.length; i++) await playMatch(host, guest, MODES[i], i);

    console.log('\n▶ Pantallas (escritorio)');
    await visit(host, '/', 'home-desktop', 'Partida rápida');
    await visit(host, '/perfil/HostDesk', 'profile-desktop', 'HostDesk');
    await visit(host, '/historial', 'history-desktop', 'Historial de partidas');
    const hrows = await host.getByTestId('history-row').count();
    check(hrows === MODES.length, `historial con ${hrows} partida(s)`);
    if (hrows) {
      await host.getByTestId('history-row').first().click();
      await host.getByText('Solución').first().waitFor({ timeout: 8000 });
      check(true, 'detalle de partida con soluciones');
      await host.screenshot({ path: path.join(shots, 'match-detail-desktop.png'), fullPage: true });
    }
    await visit(host, '/rankings', 'rankings-desktop', 'HostDesk');
    await visit(host, '/amigos', 'friends-desktop', 'Amigos');
    await visit(host, '/cuenta', 'account-desktop', 'Ajustes de cuenta');
    await visit(host, '/perfil/editar', 'edit-profile-desktop');
    await visit(host, '/admin', 'admin-desktop', 'Panel de administración');
    for (const tab of ['Revisión', 'Preguntas', 'Duplicados', 'Animes y personajes', 'Fuentes', 'IA', 'Tiempos', 'Usuarios', 'Imágenes', 'Errores']) {
      await host.getByRole('tab', { name: tab }).or(host.getByRole('button', { name: tab, exact: true })).first().click();
      await host.waitForLoadState('networkidle');
      await host.waitForTimeout(300);
    }
    check(true, 'todas las pestañas del panel de administración cargan');

    console.log('\n▶ Pantallas (móvil)');
    await visit(guest, '/', 'home-mobile', 'Partida rápida');
    await visit(guest, '/perfil/GuestPhone', 'profile-mobile', 'GuestPhone');
    await visit(guest, '/historial', 'history-mobile', 'Historial de partidas');
    await visit(guest, '/rankings', 'rankings-mobile');
    await visit(guest, '/amigos', 'friends-mobile', 'Amigos');
    await visit(guest, '/cuenta', 'account-mobile', 'Ajustes de cuenta');
    await guest.goto(`${BASE}/admin`);
    await guest.waitForLoadState('networkidle');
    check(!(await guest.getByText('Panel de administración').isVisible().catch(() => false)), 'un usuario normal no ve el panel de administración');

    problems.push(...hp, ...gp);
    check(problems.length === 0, `sin errores de JavaScript ni respuestas 5xx${problems.length ? ':\n    ' + problems.join('\n    ') : ''}`);
  } catch (e) {
    failures.push(String(e?.stack ?? e));
    console.error(e);
    console.log('\n--- log del servidor ---\n' + log.slice(-4000));
  } finally {
    await browser.close();
    stopServer();
  }
  console.log(`\n${failures.length ? `✗ ${failures.length} fallo(s)` : '✓ e2e OK'} — capturas en ${path.relative(process.cwd(), shots)}`);
  process.exit(failures.length ? 1 : 0);
}

main();

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DIFFICULTIES, DIFFICULTY_INFO, MODE_INFO } from '@animearena/shared';
import { Alert, Button, Card, EmptyState, Field, Modal, PageTitle, Pill, Spinner, Tabs, useToast } from '../../components/ui';
import { BarList } from '../../components/charts';
import { api, del, errorText, get, patch, post, put } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { QuestionsAdmin } from './QuestionsAdmin';

type Tab = 'overview' | 'questions' | 'pending' | 'duplicates' | 'animes' | 'sources' | 'ai' | 'settings' | 'users' | 'gallery' | 'errors';

export function AdminPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [animes, setAnimes] = useState<any[]>([]);
  const loadAnimes = () => get('/api/admin/animes').then((r) => setAnimes(r.animes)).catch(() => {});
  useEffect(() => {
    void loadAnimes();
  }, []);
  return (
    <div>
      <PageTitle title="Panel de administración" />
      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'overview', label: 'Resumen' },
            { id: 'pending', label: 'Revisión' },
            { id: 'questions', label: 'Preguntas' },
            { id: 'duplicates', label: 'Duplicados' },
            { id: 'animes', label: 'Animes y personajes' },
            { id: 'sources', label: 'Fuentes' },
            { id: 'ai', label: 'IA' },
            { id: 'settings', label: 'Tiempos' },
            { id: 'users', label: 'Usuarios' },
            { id: 'gallery', label: 'Imágenes' },
            { id: 'errors', label: 'Errores' },
          ]}
        />
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'questions' && <QuestionsAdmin key="all" animes={animes} />}
      {tab === 'pending' && <QuestionsAdmin key="pending" animes={animes} initialStatus="pending" />}
      {tab === 'duplicates' && <Duplicates />}
      {tab === 'animes' && <AnimesAdmin animes={animes} reload={loadAnimes} />}
      {tab === 'sources' && <Sources />}
      {tab === 'ai' && <AiAdmin animes={animes} />}
      {tab === 'settings' && <SettingsAdmin />}
      {tab === 'users' && <UsersAdmin />}
      {tab === 'gallery' && <GalleryAdmin animes={animes} />}
      {tab === 'errors' && <ErrorsAdmin />}
    </div>
  );
}

function Overview() {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    get('/api/admin/overview').then(setD).catch(() => {});
  }, []);
  if (!d) return <Spinner />;
  const c = d.counts;
  const inv: Record<string, number> = {};
  for (const r of d.inventory) inv[r.title] = (inv[r.title] ?? 0) + r.n;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Usuarios', c.users, `+${c.new_users} en 7 días`],
          ['En línea ahora', d.online, `${d.activeRooms} salas · ${d.playingRooms} jugando`],
          ['Partidas', c.matches, `${c.matches_today} hoy`],
          ['Preguntas aprobadas', c.approved, `${c.pending} pendientes · ${c.rejected} rechazadas`],
        ].map(([l, v, s]) => (
          <Card key={l as string} className="p-4">
            <div className="text-2xl font-black">{v}</div>
            <div className="text-sm font-semibold">{l}</div>
            <div className="text-xs text-slate-500">{s}</div>
          </Card>
        ))}
      </div>
      {c.errors_today > 0 && <Alert kind="warn">{c.errors_today} errores registrados en las últimas 24 h.</Alert>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <h3 className="mb-3 font-bold">Partidas por modo</h3>
          <BarList rows={d.byMode.map((m: any) => ({ label: MODE_INFO[m.mode as keyof typeof MODE_INFO]?.name ?? m.mode, value: m.n }))} empty="Sin partidas todavía" />
        </Card>
        <Card>
          <h3 className="mb-3 font-bold">Partidas (14 días)</h3>
          <BarList rows={d.perDay.map((p: any) => ({ label: p.day, value: p.matches, sub: `${p.players} jugadores` }))} empty="Sin partidas recientes" />
        </Card>
        <Card>
          <h3 className="mb-3 font-bold">Inventario aprobado por anime</h3>
          <BarList rows={Object.entries(inv).map(([label, value]) => ({ label, value }))} color="#38bdf8" />
        </Card>
      </div>
      <Card>
        <h3 className="mb-2 font-bold">Preguntas más difíciles (≥5 respuestas)</h3>
        {d.hardest.length === 0 ? <p className="text-sm text-slate-500">Aún no hay suficientes respuestas.</p> : (
          <ul className="space-y-1 text-sm">{d.hardest.map((h: any) => <li key={h.id}>{Math.round((h.times_correct / h.times_answered) * 100)} % · {h.prompt}</li>)}</ul>
        )}
      </Card>
      <p className="text-xs text-slate-500">IA: {d.ai.enabled ? `activada (${d.ai.model}${d.ai.autoApprove ? ', aprobación automática' : ', requiere revisión'})` : 'desactivada (configura ANTHROPIC_API_KEY)'}</p>
    </div>
  );
}

function Duplicates() {
  const toast = useToast();
  const [pairs, setPairs] = useState<any[] | null>(null);
  const load = () => get('/api/admin/duplicates').then((r) => setPairs(r.pairs));
  useEffect(() => {
    void load();
  }, []);
  const reject = async (id: string) => {
    await post(`/api/admin/questions/${id}/status`, { status: 'rejected', note: 'Duplicada' }).catch((e) => toast(errorText(e), 'error'));
    void load();
  };
  if (!pairs) return <Spinner />;
  if (!pairs.length) return <Card><EmptyState icon="✨" title="No se han detectado preguntas casi duplicadas" /></Card>;
  return (
    <div className="space-y-2">
      {pairs.map((p) => (
        <Card key={`${p.a_id}${p.b_id}`} className="p-3 text-sm">
          <div className="mb-2 text-xs text-slate-400">{p.anime_title} · similitud {Math.round(p.score * 100)} %</div>
          {[['a', p.a_id, p.a_prompt, p.a_status], ['b', p.b_id, p.b_prompt, p.b_status]].map(([k, id, prompt, status]) => (
            <div key={k} className="flex items-center gap-2 py-1">
              <span className="flex-1">{prompt}</span>
              <Pill>{status}</Pill>
              <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => reject(id)}>Rechazar</Button>
            </div>
          ))}
        </Card>
      ))}
    </div>
  );
}

function AnimesAdmin({ animes, reload }: { animes: any[]; reload: () => void }) {
  const toast = useToast();
  const [edit, setEdit] = useState<any | null>(null);
  const [chars, setChars] = useState<{ anime: any; list: any[] } | null>(null);
  const [newChar, setNewChar] = useState('');
  const openChars = async (a: any) => setChars({ anime: a, list: (await get(`/api/admin/animes/${a.id}/characters`)).characters });
  const saveAnime = async (e: FormEvent) => {
    e.preventDefault();
    const body = { slug: edit.slug, title: edit.title, description: edit.description, color: edit.color, color2: edit.color2, emblem: edit.emblem, yearStart: edit.year_start ? Number(edit.year_start) : null, studio: edit.studio || null, genres: String(edit.genres ?? '').split(',').map((g: string) => g.trim()).filter(Boolean), active: edit.active };
    try {
      if (edit.id) await patch(`/api/admin/animes/${edit.id}`, body);
      else await post('/api/admin/animes', body);
      setEdit(null);
      reload();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };
  return (
    <div className="space-y-3">
      <Button onClick={() => setEdit({ slug: '', title: '', description: '', color: '#7c3aed', color2: '#0ea5e9', emblem: '', year_start: '', studio: '', genres: '', active: true })}>+ Nuevo anime</Button>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">Anime</th><th>Preguntas</th><th>Personajes</th><th>Activo</th><th /></tr></thead>
          <tbody>
            {animes.map((a) => (
              <tr key={a.id} className="border-t border-white/5">
                <td className="px-4 py-2"><span className="mr-2 inline-grid h-7 w-7 place-items-center rounded font-jp" style={{ background: `linear-gradient(135deg,${a.color},${a.color2})` }}>{a.emblem}</span>{a.title}</td>
                <td>{a.questions}</td>
                <td>{a.characters}</td>
                <td>{a.active ? '✓' : '—'}</td>
                <td className="space-x-2 px-4 text-right">
                  <button className="text-xs font-bold text-violet-300" onClick={() => setEdit({ ...a, genres: a.genres.join(', ') })}>Editar</button>
                  <button className="text-xs font-bold text-sky-300" onClick={() => openChars(a)}>Personajes</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar anime' : 'Nuevo anime'}>
        {edit && (
          <form onSubmit={saveAnime} className="space-y-3">
            <Field label="Título" required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <Field label="Identificador (slug)" required pattern="[a-z0-9-]+" value={edit.slug} onChange={(e) => setEdit({ ...edit, slug: e.target.value })} />
            <Field label="Descripción (sin spoilers)" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            <div className="grid grid-cols-3 gap-2">
              <Field label="Color 1" type="color" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} />
              <Field label="Color 2" type="color" value={edit.color2} onChange={(e) => setEdit({ ...edit, color2: e.target.value })} />
              <Field label="Emblema" maxLength={4} value={edit.emblem} onChange={(e) => setEdit({ ...edit, emblem: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Año" type="number" value={edit.year_start ?? ''} onChange={(e) => setEdit({ ...edit, year_start: e.target.value })} />
              <Field label="Estudio" value={edit.studio ?? ''} onChange={(e) => setEdit({ ...edit, studio: e.target.value })} />
            </div>
            <Field label="Géneros (separados por comas)" value={edit.genres} onChange={(e) => setEdit({ ...edit, genres: e.target.value })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Activo (seleccionable en partidas)</label>
            <Button type="submit">Guardar</Button>
          </form>
        )}
      </Modal>
      <Modal open={!!chars} onClose={() => setChars(null)} title={`Personajes · ${chars?.anime.title ?? ''}`}>
        {chars && (
          <div className="space-y-3">
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await post(`/api/admin/animes/${chars.anime.id}/characters`, { name: newChar });
                  setNewChar('');
                  await openChars(chars.anime);
                  reload();
                } catch (err) {
                  toast(errorText(err), 'error');
                }
              }}
            >
              <input value={newChar} onChange={(e) => setNewChar(e.target.value)} placeholder="Nombre del personaje" className="flex-1 rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-sm" required />
              <Button type="submit">Añadir</Button>
            </form>
            <ul className="max-h-80 divide-y divide-white/5 overflow-y-auto text-sm">
              {chars.list.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-1.5">
                  <span className="flex-1">{c.name}</span>
                  <span className="text-xs text-slate-500">{c.questions} preguntas</span>
                  <button className="text-xs text-rose-300" onClick={async () => { await del(`/api/admin/characters/${c.id}`); await openChars(chars.anime); reload(); }}>Eliminar</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Sources() {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const load = () => get('/api/admin/sources').then(setD);
  useEffect(() => {
    void load();
  }, []);
  if (!d) return <Spinner />;
  return (
    <Card className="space-y-2">
      {d.missing > 0 && <Alert kind="warn">{d.missing} preguntas no tienen fuente de verificación.</Alert>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Fuente</th><th className="text-right">Preguntas</th><th className="text-right">Aprobadas</th><th /></tr></thead>
        <tbody>
          {d.sources.map((s: any) => (
            <tr key={s.source} className="border-t border-white/5">
              <td className="py-1.5">{s.source || <i className="text-slate-500">(vacía)</i>}</td>
              <td className="text-right">{s.questions}</td>
              <td className="text-right">{s.approved}</td>
              <td className="text-right">
                <button
                  className="text-xs font-bold text-violet-300"
                  onClick={async () => {
                    const to = prompt('Nuevo nombre de la fuente', s.source);
                    if (!to) return;
                    const r = await post('/api/admin/sources/rename', { from: s.source, to }).catch((e) => toast(errorText(e), 'error'));
                    if (r) toast(`${r.updated} preguntas actualizadas`, 'success');
                    void load();
                  }}
                >
                  Renombrar
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function AiAdmin({ animes }: { animes: any[] }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [form, setForm] = useState({ animeId: '', spec: 0, difficulty: 'normal', includeManga: false, count: 6 });
  const load = () => get('/api/admin/ai/jobs').then(setD);
  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!form.animeId && animes[0]) setForm((f) => ({ ...f, animeId: animes[0].id }));
  }, [animes, form.animeId]);
  if (!d) return <Spinner />;
  const run = async () => {
    try {
      await post('/api/admin/ai/jobs', form);
      toast('Trabajo de generación lanzado', 'success');
      void load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const sel = 'rounded-lg border border-white/10 bg-ink-900 px-2 py-2 text-sm';
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h3 className="font-bold">Generar preguntas con IA</h3>
        {!d.enabled && <Alert kind="warn">La generación con IA está desactivada: configura ANTHROPIC_API_KEY en el servidor. Las partidas usan solo preguntas verificadas almacenadas.</Alert>}
        <p className="text-xs text-slate-400">Cada lote pasa por una segunda verificación independiente y por el detector de duplicados. Las preguntas quedan pendientes de revisión en la pestaña «Revisión» (salvo aprobación automática).</p>
        <div className="flex flex-wrap gap-2">
          <select className={sel} value={form.animeId} onChange={(e) => setForm({ ...form, animeId: e.target.value })} aria-label="Anime">{animes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
          <select className={sel} value={form.spec} onChange={(e) => setForm({ ...form, spec: Number(e.target.value) })} aria-label="Tipo">{d.specs.map((s: any, i: number) => <option key={i} value={i}>{s.label.slice(0, 60)}</option>)}</select>
          <select className={sel} value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} aria-label="Dificultad">{DIFFICULTIES.map((x) => <option key={x} value={x}>{DIFFICULTY_INFO[x].label}</option>)}</select>
          <input className={sel} type="number" min={1} max={15} value={form.count} onChange={(e) => setForm({ ...form, count: Number(e.target.value) })} aria-label="Cantidad" />
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.includeManga} onChange={(e) => setForm({ ...form, includeManga: e.target.checked })} /> Manga</label>
          <Button disabled={!d.enabled} onClick={run}>Generar</Button>
        </div>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">Fecha</th><th>Anime</th><th>Tipo</th><th>Estado</th><th>Resultado</th></tr></thead>
          <tbody>
            {d.jobs.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Sin trabajos todavía</td></tr>}
            {d.jobs.map((j: any) => (
              <tr key={j.id} className="border-t border-white/5">
                <td className="px-4 py-2 text-xs">{dateTime(j.created_at)}</td>
                <td>{j.anime_title}</td>
                <td className="text-xs">{j.qtype}/{j.category} · {j.difficulty}</td>
                <td><Pill color={j.status === 'done' ? '#4ade80' : j.status === 'failed' ? '#f43f5e' : '#facc15'}>{j.status}</Pill></td>
                <td className="text-xs text-slate-400">{j.error ?? `${j.generated ?? 0} generadas · ${j.accepted ?? 0} aceptadas · ${j.rejected ?? 0} descartadas`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function SettingsAdmin() {
  const toast = useToast();
  const [s, setS] = useState<any>(null);
  useEffect(() => {
    get('/api/admin/settings').then((r) => setS(r.settings));
  }, []);
  if (!s) return <Spinner />;
  const save = async () => {
    try {
      const r = await put('/api/admin/settings', s);
      setS(r.settings);
      toast('Tiempos guardados. Se aplican a las próximas preguntas.', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <Card className="max-w-xl space-y-3">
      <h3 className="font-bold">Temporizadores por dificultad (segundos)</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {DIFFICULTIES.map((d) => <Field key={d} label={DIFFICULTY_INFO[d].label} type="number" min={3} max={120} value={s.timers[d]} onChange={(e) => setS({ ...s, timers: { ...s.timers, [d]: Number(e.target.value) } })} />)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Revelación de respuesta (s)" type="number" min={1} max={30} step={0.5} value={s.revealSeconds} onChange={(e) => setS({ ...s, revealSeconds: Number(e.target.value) })} />
        <Field label="Ranking entre preguntas (s)" type="number" min={2} max={60} value={s.leaderboardSeconds} onChange={(e) => setS({ ...s, leaderboardSeconds: Number(e.target.value) })} />
      </div>
      <p className="text-xs text-slate-500">Algunos modos multiplican el tiempo base (p. ej. Cronología ×2, Conexiones ×1,8).</p>
      <Button onClick={save}>Guardar</Button>
    </Card>
  );
}

function UsersAdmin() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<any[] | null>(null);
  const load = () => get(`/api/admin/users${search ? `?search=${encodeURIComponent(search)}` : ''}`).then((r) => setUsers(r.users));
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [search]);
  const act = async (id: string, body: any) => {
    try {
      await patch(`/api/admin/users/${id}`, body);
      void load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <div className="space-y-3">
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por usuario o email" className="w-full rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5" />
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-2">Usuario</th><th>Email</th><th>Nivel</th><th>MMR</th><th>Partidas</th><th>Alta</th><th /></tr></thead>
          <tbody>
            {users?.map((u) => (
              <tr key={u.id} className="border-t border-white/5">
                <td className="px-4 py-2 font-semibold">{u.online && <span className="text-emerald-400">● </span>}{u.username} {u.role === 'admin' && <Pill color="#facc15">admin</Pill>} {u.banned_at && <Pill color="#f43f5e">suspendido</Pill>}</td>
                <td className="text-xs">{u.email} {u.email_verified_at ? '✓' : ''}</td>
                <td>{u.level}</td>
                <td>{u.mmr}</td>
                <td>{u.games_played} ({u.wins} V)</td>
                <td className="text-xs">{dateTime(u.created_at)}</td>
                <td className="space-x-2 px-4 text-right text-xs">
                  <button className="font-bold text-amber-300" onClick={() => act(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}>{u.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>
                  <button className="font-bold text-rose-300" onClick={() => act(u.id, { banned: !u.banned_at })}>{u.banned_at ? 'Readmitir' : 'Suspender'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function GalleryAdmin({ animes }: { animes: any[] }) {
  const toast = useToast();
  const [images, setImages] = useState<any[] | null>(null);
  const [form, setForm] = useState({ kind: 'avatar', name: '', license: '', attribution: '', animeId: '' });
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get('/api/admin/gallery').then((r) => setImages(r.images));
  useEffect(() => {
    void load();
  }, []);
  const upload = async (e: FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return toast('Elige una imagen', 'error');
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    fd.append('image', file);
    setBusy(true);
    try {
      await api('/api/admin/gallery', { method: 'POST', body: fd });
      toast('Imagen añadida. Apruébala para que los jugadores puedan usarla.', 'success');
      setForm({ ...form, name: '', attribution: '' });
      if (fileRef.current) fileRef.current.value = '';
      void load();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-1 font-bold">Añadir imagen autorizada</h3>
        <p className="mb-3 text-xs text-slate-400">Solo imágenes con licencia o autorización explícita (no capturas ni arte oficial sin permiso). La licencia es obligatoria y se muestra a los jugadores.</p>
        <form onSubmit={upload} className="grid gap-2 sm:grid-cols-3">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="rounded-lg border border-white/10 bg-ink-900 px-2 py-2 text-sm" aria-label="Tipo"><option value="avatar">Avatar</option><option value="cover">Portada</option></select>
          <input placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-sm" />
          <input placeholder="Licencia o autorización *" required value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value })} className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-sm" />
          <input placeholder="Autor / atribución" value={form.attribution} onChange={(e) => setForm({ ...form, attribution: e.target.value })} className="rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-sm" />
          <select value={form.animeId} onChange={(e) => setForm({ ...form, animeId: e.target.value })} className="rounded-lg border border-white/10 bg-ink-900 px-2 py-2 text-sm" aria-label="Anime"><option value="">Sin anime</option>{animes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
          <input ref={fileRef} type="file" accept="image/*" className="text-sm" aria-label="Archivo" />
          <Button type="submit" loading={busy}>Subir</Button>
        </form>
      </Card>
      {!images ? <Spinner /> : images.length === 0 ? <Card><EmptyState icon="🖼️" title="La galería está vacía" /></Card> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((g) => (
            <Card key={g.id} className="p-2">
              <img src={g.url} alt={g.name} className={g.kind === 'cover' ? 'h-20 w-full rounded object-cover' : 'mx-auto h-24 w-24 rounded-full object-cover'} />
              <div className="mt-2 truncate text-sm font-bold">{g.name || '(sin nombre)'}</div>
              <div className="truncate text-[11px] text-slate-400">{g.license}{g.attribution && ` · ${g.attribution}`}</div>
              <div className="mt-2 flex gap-1">
                <Button variant={g.approved ? 'ghost' : 'success'} className="flex-1 px-2 py-1 text-xs" onClick={() => patch(`/api/admin/gallery/${g.id}`, { approved: !g.approved }).then(load)}>{g.approved ? 'Retirar' : 'Aprobar'}</Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => confirm('¿Eliminar imagen?') && del(`/api/admin/gallery/${g.id}`).then(load)}>✕</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function ErrorsAdmin() {
  const [errors, setErrors] = useState<any[] | null>(null);
  const load = () => get('/api/admin/errors').then((r) => setErrors(r.errors));
  useEffect(() => {
    void load();
  }, []);
  if (!errors) return <Spinner />;
  return (
    <div className="space-y-2">
      <div className="flex justify-end"><Button variant="ghost" onClick={() => del('/api/admin/errors').then(load)}>Vaciar registro</Button></div>
      {errors.length === 0 ? <Card><EmptyState icon="✅" title="Sin errores registrados" /></Card> : errors.map((e) => (
        <Card key={e.id} className="p-3">
          <div className="text-xs text-slate-400">{dateTime(e.created_at)} · {e.source}</div>
          <div className="font-mono text-sm text-rose-300">{e.message}</div>
          {e.context && <pre className="mt-1 overflow-x-auto text-[11px] text-slate-500">{JSON.stringify(e.context)}</pre>}
          {e.stack && <details className="text-[11px] text-slate-500"><summary>stack</summary><pre className="overflow-x-auto">{e.stack}</pre></details>}
        </Card>
      ))}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { DIFFICULTIES, DIFFICULTY_INFO, GAME_MODES, MODE_INFO, QUESTION_COUNTS, type Difficulty, type GameMode, type RoomConfig } from '@animearena/shared';
import { Alert, Button, Card, PageTitle, Pill, useToast } from '../components/ui';
import { errorText, get, post } from '../lib/api';
import { cx } from '../lib/format';

export interface AnimeRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  color: string;
  color2: string;
  emblem: string;
  cover_url: string | null;
  year_start: number | null;
  studio: string | null;
  genres: string[];
  questions: number;
  manga_questions: number;
}

const STEPS = ['Modo', 'Animes', 'Configuración'] as const;

export function PlayPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const step = Math.min(2, Math.max(0, Number(params.get('paso') ?? 0)));
  const setStep = (n: number) => setParams((p) => {
    p.set('paso', String(n));
    return p;
  });
  const [mode, setMode] = useState<GameMode>((params.get('modo') as GameMode) || 'general');
  const [animes, setAnimes] = useState<AnimeRow[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [count, setCount] = useState<number>(10);
  const [includeManga, setIncludeManga] = useState(false);
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [ranked, setRanked] = useState(false);
  const [available, setAvailable] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    get<{ animes: AnimeRow[] }>('/api/animes').then((r) => setAnimes(r.animes)).catch((e) => setError(errorText(e)));
  }, []);

  useEffect(() => {
    if (!selected.length) return setAvailable(null);
    const t = setTimeout(() => {
      get<{ available: Record<string, number> }>(`/api/rooms/availability/check?animeIds=${selected.join(',')}&includeManga=${includeManga}`)
        .then((r) => setAvailable(r.available))
        .catch(() => setAvailable(null));
    }, 200);
    return () => clearTimeout(t);
  }, [selected, includeManga]);

  const filtered = useMemo(() => (animes ?? []).filter((a) => a.title.toLowerCase().includes(search.toLowerCase())), [animes, search]);
  const avail = available?.[mode] ?? null;

  const create = async () => {
    setBusy(true);
    setError('');
    const cfg: RoomConfig = { animeIds: selected, mode, difficulty, questionCount: count, includeManga, visibility, ranked: visibility === 'public' && ranked };
    try {
      const r = await post<{ code: string }>('/api/rooms', cfg);
      toast(`Sala ${r.code} creada`, 'success');
      nav(`/sala/${r.code}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageTitle title="Crear partida" subtitle="Elige el modo, los animes y las reglas. Después invita a tus amigos con el código." />
      <ol className="mb-6 flex gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button
              onClick={() => (i === 0 || (i === 1) || (i === 2 && selected.length)) && setStep(i)}
              className={cx('w-full rounded-xl border px-3 py-2 text-left text-sm font-bold transition', i === step ? 'border-violet-500 bg-violet-500/15' : i < step ? 'border-white/10 bg-white/5 text-slate-300' : 'border-white/5 text-slate-500')}
            >
              <span className="mr-2 text-xs text-slate-500">{i + 1}</span>
              {s}
            </button>
          </li>
        ))}
      </ol>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {step === 0 && (
        <div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {GAME_MODES.map((m) => {
              const info = MODE_INFO[m];
              const active = mode === m;
              return (
                <motion.button
                  key={m}
                  whileHover={{ y: -2 }}
                  onClick={() => setMode(m)}
                  className={cx('relative overflow-hidden rounded-2xl border p-4 text-left transition', active ? 'border-transparent ring-2' : 'border-white/10 bg-ink-850 hover:border-white/20')}
                  style={active ? { background: `linear-gradient(135deg, ${info.accent}33, #121024)`, boxShadow: `0 0 0 2px ${info.accent}` } : undefined}
                  aria-pressed={active}
                >
                  <div className="flex items-start gap-3">
                    <span className="text-3xl">{info.icon}</span>
                    <div>
                      <div className="text-xs font-black text-slate-500">MODO {info.number}</div>
                      <div className="text-lg font-black" style={{ color: info.accent }}>{info.name}</div>
                      <div className="text-xs text-slate-400">{info.tagline}</div>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-slate-300">{info.description}</p>
                </motion.button>
              );
            })}
          </div>
          <Card className="mt-4">
            <h3 className="font-black" style={{ color: MODE_INFO[mode].accent }}>
              {MODE_INFO[mode].icon} Reglas de {MODE_INFO[mode].name}
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">
              {MODE_INFO[mode].rules.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="mt-2 text-sm text-slate-400"><b>Puntuación:</b> {MODE_INFO[mode].scoring}</p>
          </Card>
          <div className="mt-4 flex justify-end">
            <Button onClick={() => setStep(1)}>Siguiente: animes →</Button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar anime…" aria-label="Buscar anime" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 outline-none focus:border-violet-500" />
            <Button variant="ghost" onClick={() => setSelected(animes?.map((a) => a.id) ?? [])}>Todos</Button>
            <Button variant="ghost" onClick={() => setSelected([])}>Ninguno</Button>
          </div>
          {!animes ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-white/5" />)}</div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {filtered.map((a) => {
                const on = selected.includes(a.id);
                return (
                  <button
                    key={a.id}
                    onClick={() => setSelected((s) => (on ? s.filter((x) => x !== a.id) : [...s, a.id]))}
                    aria-pressed={on}
                    className={cx('group relative h-40 overflow-hidden rounded-2xl border text-left transition', on ? 'border-transparent ring-2 ring-sakura-500' : 'border-white/10 hover:border-white/25')}
                    style={{ background: a.cover_url ? `center/cover url(${a.cover_url})` : `linear-gradient(135deg, ${a.color}, ${a.color2})` }}
                  >
                    <div className="screentone absolute inset-0 opacity-50" />
                    <span className="absolute -bottom-6 -right-2 font-jp text-[110px] font-black leading-none text-white/15">{a.emblem}</span>
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-3">
                      <div className="font-black leading-tight drop-shadow">{a.title}</div>
                      <div className="text-xs text-white/70">
                        {a.studio} · {a.year_start} · {a.questions} preguntas
                      </div>
                    </div>
                    <span className={cx('absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border-2 text-sm font-black', on ? 'border-sakura-500 bg-sakura-500' : 'border-white/50 bg-black/30')}>{on ? '✓' : ''}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="sticky bottom-16 mt-4 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-ink-900/95 p-3 backdrop-blur md:bottom-2">
            <span className="text-sm text-slate-300">
              {selected.length} seleccionado{selected.length === 1 ? '' : 's'}
              {avail != null && <span className="ml-2 text-slate-500">· {avail} rondas disponibles en {MODE_INFO[mode].name}</span>}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setStep(0)}>← Modo</Button>
              <Button disabled={!selected.length} onClick={() => setStep(2)}>Siguiente →</Button>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2 space-y-6">
            <section>
              <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-400">Dificultad</h3>
              <div className="grid gap-2 sm:grid-cols-4">
                {DIFFICULTIES.map((d) => {
                  const info = DIFFICULTY_INFO[d];
                  const active = difficulty === d;
                  return (
                    <button key={d} onClick={() => setDifficulty(d)} aria-pressed={active} className={cx('rounded-xl border p-3 text-left transition', active ? 'bg-white/10' : 'border-white/10 hover:bg-white/5')} style={active ? { borderColor: info.color } : undefined}>
                      <div className="font-black" style={{ color: info.color }}>{info.label}</div>
                      <div className="text-xs text-slate-400">{Math.round(info.seconds * MODE_INFO[mode].timeFactor)} s · ×{info.mult} pts</div>
                      <div className="mt-1 text-[11px] text-slate-500">{info.blurb}</div>
                    </button>
                  );
                })}
              </div>
              {(mode === 'tower' || mode === 'survival') && <p className="mt-2 text-xs text-amber-300">En {MODE_INFO[mode].name} la dificultad sube por tramos a partir de la elegida.</p>}
            </section>
            <section>
              <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-400">Número de preguntas</h3>
              <div className="flex flex-wrap gap-2">
                {QUESTION_COUNTS.map((n) => (
                  <button key={n} onClick={() => setCount(n)} aria-pressed={count === n} className={cx('rounded-xl border px-4 py-2 font-black', count === n ? 'border-violet-500 bg-violet-500/20' : 'border-white/10 hover:bg-white/5')}>
                    {n}
                  </button>
                ))}
              </div>
            </section>
            <section className="grid gap-3 sm:grid-cols-2">
              <Toggle label="Incluir contenido del manga" desc="Puede contener spoilers de capítulos no adaptados al anime." checked={includeManga} onChange={setIncludeManga} />
              <Toggle label="Sala pública" desc="Aparece en la lista de salas y cualquiera puede unirse." checked={visibility === 'public'} onChange={(v) => setVisibility(v ? 'public' : 'private')} />
              <Toggle label="Clasificatoria" desc="Cambia el MMR. Solo en salas públicas con 2+ jugadores." checked={visibility === 'public' && ranked} disabled={visibility !== 'public'} onChange={setRanked} />
            </section>
          </Card>
          <Card className="h-fit space-y-3">
            <h3 className="font-black">Resumen</h3>
            <div className="flex items-center gap-2">
              <span className="text-2xl">{MODE_INFO[mode].icon}</span>
              <span className="font-bold" style={{ color: MODE_INFO[mode].accent }}>{MODE_INFO[mode].name}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {selected.map((id) => <Pill key={id}>{animes?.find((a) => a.id === id)?.title}</Pill>)}
            </div>
            <div className="text-sm text-slate-300">
              {DIFFICULTY_INFO[difficulty].label} · {count} preguntas · {includeManga ? 'con manga' : 'solo anime'} · {visibility === 'public' ? 'pública' : 'privada'}
              {visibility === 'public' && ranked ? ' · clasificatoria' : ''}
            </div>
            {avail != null && avail < count && (
              <Alert kind="warn">
                Solo hay {avail} rondas disponibles para esta combinación. {avail === 0 ? 'Elige otros animes o modo.' : 'La partida tendrá menos preguntas.'}
              </Alert>
            )}
            <Button className="w-full py-3" loading={busy} disabled={!selected.length || avail === 0} onClick={create}>
              Crear sala
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => setStep(1)}>← Animes</Button>
          </Card>
        </div>
      )}
    </div>
  );
}

export function Toggle({ label, desc, checked, onChange, disabled }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3', disabled && 'cursor-not-allowed opacity-50')}>
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={cx('mt-0.5 flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400', checked ? 'bg-violet-600' : 'bg-white/15')}>
        <span className={cx('h-5 w-5 rounded-full bg-white transition', checked && 'translate-x-5')} />
      </span>
      <span>
        <span className="block text-sm font-bold">{label}</span>
        {desc && <span className="block text-xs text-slate-400">{desc}</span>}
      </span>
    </label>
  );
}

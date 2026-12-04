import { useEffect, useState } from 'react';
import { DIFFICULTIES, DIFFICULTY_INFO, GAME_MODES, MODE_INFO, QUESTION_CATEGORIES } from '@animearena/shared';
import { Alert, Button, Card, EmptyState, Modal, Pill, Spinner, useToast } from '../../components/ui';
import { errorText, get, post, put, del } from '../../lib/api';
import { cx } from '../../lib/format';

interface QRow {
  id: string;
  type: 'mcq' | 'tf' | 'order' | 'match';
  prompt: string;
  options: { id: string; text: string }[] | null;
  correct_option_id: string | null;
  payload: any;
  explanation: string;
  anime_id: string;
  anime_title: string;
  category: string;
  difficulty: string;
  modes: string[];
  source: string;
  status: 'pending' | 'approved' | 'rejected';
  origin: string;
  verification_source: string;
  ai_verification: any;
  times_used: number;
  times_answered: number;
  times_correct: number;
  created_at: string;
  review_note: string | null;
}

const STATUS_COLOR = { pending: '#facc15', approved: '#4ade80', rejected: '#f43f5e' } as const;
const STATUS_LABEL = { pending: 'Pendiente', approved: 'Aprobada', rejected: 'Rechazada' } as const;

export function QuestionsAdmin({ animes, initialStatus }: { animes: { id: string; title: string }[]; initialStatus?: string }) {
  const toast = useToast();
  const [filters, setFilters] = useState<Record<string, string>>({ status: initialStatus ?? '' });
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; questions: QRow[] } | null>(null);
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const load = () => {
    const qs = new URLSearchParams(Object.entries({ ...filters, page: String(page) }).filter(([, v]) => v !== ''));
    get<{ total: number; questions: QRow[] }>(`/api/admin/questions?${qs}`).then(setData).catch((e) => toast(errorText(e), 'error'));
  };
  useEffect(load, [filters, page]);

  const setStatus = async (id: string, status: string) => {
    const note = status === 'rejected' ? prompt('Motivo del rechazo (opcional)') ?? undefined : undefined;
    try {
      await post(`/api/admin/questions/${id}/status`, { status, note });
      load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const bulk = async (status: 'approved' | 'rejected') => {
    try {
      const r = await post('/api/admin/questions/bulk-status', { ids: selected, status });
      toast(`${r.updated} preguntas actualizadas`, 'success');
      setSelected([]);
      load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const F = (k: string, v: string) => {
    setPage(0);
    setFilters((f) => ({ ...f, [k]: v }));
  };

  return (
    <div className="space-y-3">
      <Card className="flex flex-wrap gap-2 p-3">
        <input placeholder="Buscar texto…" value={filters.search ?? ''} onChange={(e) => F('search', e.target.value)} className="min-w-[160px] flex-1 rounded-lg border border-white/10 bg-ink-900 px-3 py-1.5 text-sm" />
        <Sel value={filters.status} onChange={(v) => F('status', v)} label="Estado" opts={[['pending', 'Pendientes'], ['approved', 'Aprobadas'], ['rejected', 'Rechazadas']]} />
        <Sel value={filters.animeId} onChange={(v) => F('animeId', v)} label="Anime" opts={animes.map((a) => [a.id, a.title])} />
        <Sel value={filters.type} onChange={(v) => F('type', v)} label="Tipo" opts={[['mcq', '4 opciones'], ['tf', 'V/F'], ['order', 'Orden'], ['match', 'Parejas']]} />
        <Sel value={filters.difficulty} onChange={(v) => F('difficulty', v)} label="Dificultad" opts={DIFFICULTIES.map((d) => [d, DIFFICULTY_INFO[d].label])} />
        <Sel value={filters.mode} onChange={(v) => F('mode', v)} label="Modo" opts={GAME_MODES.map((m) => [m, MODE_INFO[m].name])} />
        <Sel value={filters.origin} onChange={(v) => F('origin', v)} label="Origen" opts={[['seed', 'Semilla'], ['ai', 'IA'], ['admin', 'Admin']]} />
        <Sel value={filters.source} onChange={(v) => F('source', v)} label="Fuente" opts={[['anime', 'Anime'], ['manga', 'Manga']]} />
        <Button onClick={() => setEditing({ id: null })}>+ Nueva</Button>
      </Card>
      {selected.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/10 p-2 text-sm">
          <span className="flex-1">{selected.length} seleccionadas</span>
          <Button variant="success" className="py-1" onClick={() => bulk('approved')}>Aprobar</Button>
          <Button variant="danger" className="py-1" onClick={() => bulk('rejected')}>Rechazar</Button>
        </div>
      )}
      {!data ? (
        <div className="grid place-items-center py-12"><Spinner /></div>
      ) : data.questions.length === 0 ? (
        <Card><EmptyState icon="🗂️" title="No hay preguntas con estos filtros" /></Card>
      ) : (
        <>
          <p className="text-xs text-slate-500">{data.total} preguntas</p>
          <div className="space-y-2">
            {data.questions.map((q) => (
              <Card key={q.id} className="p-3">
                <div className="flex gap-3">
                  <input type="checkbox" className="mt-1" checked={selected.includes(q.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, q.id] : s.filter((x) => x !== q.id)))} aria-label="Seleccionar" />
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Pill color={STATUS_COLOR[q.status]}>{STATUS_LABEL[q.status]}</Pill>
                      <Pill>{q.anime_title}</Pill>
                      <Pill>{q.type}</Pill>
                      <Pill>{QUESTION_CATEGORIES[q.category] ?? q.category}</Pill>
                      <Pill color={DIFFICULTY_INFO[q.difficulty as keyof typeof DIFFICULTY_INFO]?.color}>{DIFFICULTY_INFO[q.difficulty as keyof typeof DIFFICULTY_INFO]?.label}</Pill>
                      {q.source === 'manga' && <Pill color="#f472b6">manga</Pill>}
                      <span className="text-slate-500">{q.origin} · usada {q.times_used} · {q.times_answered ? `${Math.round((q.times_correct / q.times_answered) * 100)} % aciertos` : 'sin respuestas'}</span>
                    </div>
                    <p className="font-semibold">{q.prompt}</p>
                    <QuestionAnswer q={q} />
                    <p className="mt-1 text-xs text-slate-400">{q.explanation}</p>
                    <p className="mt-1 text-[11px] text-slate-500">Fuente de verificación: {q.verification_source || <span className="text-amber-300">— sin fuente —</span>}</p>
                    {q.ai_verification && <AiVerdict v={q.ai_verification} />}
                    {q.review_note && <p className="mt-1 text-[11px] text-rose-300">Nota de revisión: {q.review_note}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    {q.status !== 'approved' && <Button variant="success" className="px-2 py-1 text-xs" onClick={() => setStatus(q.id, 'approved')}>Aprobar</Button>}
                    {q.status !== 'rejected' && <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => setStatus(q.id, 'rejected')}>Rechazar</Button>}
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing({ id: q.id })}>Editar</Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <div className="flex justify-center gap-2">
            <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>← Anterior</Button>
            <span className="self-center text-sm text-slate-400">Página {page + 1} de {Math.max(1, Math.ceil(data.total / 30))}</span>
            <Button variant="ghost" disabled={(page + 1) * 30 >= data.total} onClick={() => setPage(page + 1)}>Siguiente →</Button>
          </div>
        </>
      )}
      {editing && <QuestionEditor id={editing.id} animes={animes} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function QuestionAnswer({ q }: { q: QRow }) {
  if (q.type === 'mcq')
    return (
      <div className="mt-1 flex flex-wrap gap-1 text-xs">
        {q.options!.map((o) => <span key={o.id} className={cx('rounded px-1.5 py-0.5', o.id === q.correct_option_id ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/5 text-slate-400')}>{o.text}</span>)}
        {q.payload?.clues && <span className="text-slate-500">Pistas: {q.payload.clues.join(' · ')}</span>}
      </div>
    );
  if (q.type === 'tf') return <div className="mt-1 text-xs font-bold">{q.payload.is_true ? <span className="text-emerald-300">Verdadera</span> : <span className="text-rose-300">Falsa</span>}</div>;
  if (q.type === 'order') return <ol className="mt-1 list-decimal pl-5 text-xs text-slate-300">{q.payload.items.map((i: string) => <li key={i}>{i}</li>)}</ol>;
  return <ul className="mt-1 text-xs text-slate-300">{q.payload.pairs.map((p: any) => <li key={p.left}>{p.left} → {p.right}</li>)}</ul>;
}

function AiVerdict({ v }: { v: any }) {
  return (
    <details className="mt-1 text-[11px] text-slate-400">
      <summary className="cursor-pointer">Verificación IA · confianza {Math.round((v.verification?.confidence ?? v.confidence ?? 0) * 100)} %</summary>
      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-black/30 p-2">{JSON.stringify(v, null, 2)}</pre>
    </details>
  );
}

function Sel({ value, onChange, label, opts }: { value?: string; onChange: (v: string) => void; label: string; opts: string[][] }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={label} className="rounded-lg border border-white/10 bg-ink-900 px-2 py-1.5 text-sm">
      <option value="">{label}: todos</option>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

const EMPTY: any = {
  type: 'mcq', prompt: '', answer: '', distractors: ['', '', ''], clues: [], isTrue: true, items: ['', '', '', ''], pairs: [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }],
  explanation: '', category: 'trivia', difficulty: 'normal', source: 'anime', arc: '', season: '', episode: '', chapter: '', verificationSource: '', factKey: '',
};

function QuestionEditor({ id, animes, onClose, onSaved }: { id: string | null; animes: { id: string; title: string }[]; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState<any>(null);
  const [animeId, setAnimeId] = useState(animes[0]?.id ?? '');
  const [similar, setSimilar] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return setQ({ ...EMPTY });
    get(`/api/admin/questions/${id}`).then((r) => {
      setQ({ ...EMPTY, ...r.input, clues: r.input.clues ?? [], arc: r.input.arc ?? '', season: r.input.season ?? '', episode: r.input.episode ?? '', chapter: r.input.chapter ?? '', factKey: r.input.factKey ?? '' });
      setAnimeId(r.question.anime_id);
      setSimilar(r.similar);
    });
  }, [id]);

  const build = () => {
    const base: any = { type: q.type, prompt: q.prompt, explanation: q.explanation, category: q.category, difficulty: q.difficulty, source: q.source, arc: q.arc || null, season: q.season || null, episode: q.episode || null, chapter: q.chapter || null, verificationSource: q.verificationSource, factKey: q.factKey || null };
    if (q.type === 'mcq') Object.assign(base, { answer: q.answer, distractors: q.distractors, ...(q.clues.filter(Boolean).length ? { clues: q.clues.filter(Boolean) } : {}) });
    if (q.type === 'tf') base.isTrue = q.isTrue;
    if (q.type === 'order') base.items = q.items;
    if (q.type === 'match') base.pairs = q.pairs;
    return base;
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (id) await put(`/api/admin/questions/${id}`, { animeId, question: build() });
      else await post('/api/admin/questions', { animeId, question: build() });
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!id || !confirm('¿Eliminar esta pregunta definitivamente?')) return;
    await del(`/api/admin/questions/${id}`);
    onSaved();
  };
  const inp = 'w-full rounded-lg border border-white/10 bg-ink-900 px-3 py-2 text-sm';

  return (
    <Modal open onClose={onClose} title={id ? 'Editar pregunta' : 'Nueva pregunta'} wide>
      {!q ? (
        <Spinner />
      ) : (
        <div className="space-y-3">
          {error && <Alert>{error}</Alert>}
          {similar.length > 0 && <Alert kind="warn">Preguntas parecidas: {similar.map((s) => `«${s.prompt}» (${Math.round(s.score * 100)} %)`).join(' · ')}</Alert>}
          <div className="grid gap-2 sm:grid-cols-4">
            <select className={inp} value={animeId} onChange={(e) => setAnimeId(e.target.value)} aria-label="Anime">{animes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select>
            <select className={inp} value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value, category: { mcq: 'trivia', tf: 'true_false', order: 'chronology', match: 'connection' }[e.target.value] })} aria-label="Tipo">
              <option value="mcq">4 opciones</option><option value="tf">Verdadero/Falso</option><option value="order">Ordenar</option><option value="match">Parejas</option>
            </select>
            <select className={inp} value={q.category} onChange={(e) => setQ({ ...q, category: e.target.value })} aria-label="Categoría">{Object.entries(QUESTION_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className={inp} value={q.difficulty} onChange={(e) => setQ({ ...q, difficulty: e.target.value })} aria-label="Dificultad">{DIFFICULTIES.map((d) => <option key={d} value={d}>{DIFFICULTY_INFO[d].label}</option>)}</select>
          </div>
          <textarea className={inp} rows={2} placeholder={q.type === 'tf' ? 'Afirmación' : 'Enunciado'} value={q.prompt} onChange={(e) => setQ({ ...q, prompt: e.target.value })} />
          {q.type === 'mcq' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={cx(inp, 'border-emerald-500/50')} placeholder="Respuesta correcta" value={q.answer} onChange={(e) => setQ({ ...q, answer: e.target.value })} />
              {q.distractors.map((d: string, i: number) => <input key={i} className={inp} placeholder={`Distractor ${i + 1}`} value={d} onChange={(e) => setQ({ ...q, distractors: q.distractors.map((x: string, j: number) => (j === i ? e.target.value : x)) })} />)}
              {q.category === 'character_clues' && [0, 1, 2, 3].map((i) => <input key={`c${i}`} className={inp} placeholder={`Pista ${i + 1} (de difícil a fácil)`} value={q.clues[i] ?? ''} onChange={(e) => { const c = [...q.clues]; c[i] = e.target.value; setQ({ ...q, clues: c }); }} />)}
            </div>
          )}
          {q.type === 'tf' && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={q.isTrue} onChange={(e) => setQ({ ...q, isTrue: e.target.checked })} /> La afirmación es verdadera</label>
          )}
          {q.type === 'order' && <div className="grid gap-2">{q.items.map((it: string, i: number) => <input key={i} className={inp} placeholder={`${i + 1}º acontecimiento (orden correcto)`} value={it} onChange={(e) => setQ({ ...q, items: q.items.map((x: string, j: number) => (j === i ? e.target.value : x)) })} />)}</div>}
          {q.type === 'match' && (
            <div className="grid gap-2">
              {q.pairs.map((p: any, i: number) => (
                <div key={i} className="grid grid-cols-2 gap-2">
                  <input className={inp} placeholder="Izquierda" value={p.left} onChange={(e) => setQ({ ...q, pairs: q.pairs.map((x: any, j: number) => (j === i ? { ...x, left: e.target.value } : x)) })} />
                  <input className={inp} placeholder="Derecha" value={p.right} onChange={(e) => setQ({ ...q, pairs: q.pairs.map((x: any, j: number) => (j === i ? { ...x, right: e.target.value } : x)) })} />
                </div>
              ))}
            </div>
          )}
          <textarea className={inp} rows={2} placeholder="Explicación (se muestra tras responder)" value={q.explanation} onChange={(e) => setQ({ ...q, explanation: e.target.value })} />
          <div className="grid gap-2 sm:grid-cols-3">
            <select className={inp} value={q.source} onChange={(e) => setQ({ ...q, source: e.target.value })} aria-label="Fuente"><option value="anime">Anime</option><option value="manga">Manga (spoiler)</option></select>
            <input className={inp} placeholder="Arco" value={q.arc} onChange={(e) => setQ({ ...q, arc: e.target.value })} />
            <input className={inp} placeholder="Temporada" value={q.season} onChange={(e) => setQ({ ...q, season: e.target.value })} />
            <input className={inp} placeholder="Episodio" value={q.episode} onChange={(e) => setQ({ ...q, episode: e.target.value })} />
            <input className={inp} placeholder="Capítulo" value={q.chapter} onChange={(e) => setQ({ ...q, chapter: e.target.value })} />
            <input className={inp} placeholder="Clave de hecho (evita repetir el dato)" value={q.factKey} onChange={(e) => setQ({ ...q, factKey: e.target.value })} />
          </div>
          <input className={inp} placeholder="Fuente de verificación (obra, arco, capítulo…)" value={q.verificationSource} onChange={(e) => setQ({ ...q, verificationSource: e.target.value })} />
          <div className="flex justify-between gap-2">
            {id ? <Button variant="danger" onClick={remove}>Eliminar</Button> : <span />}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose}>Cancelar</Button>
              <Button loading={busy} onClick={save}>Guardar</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

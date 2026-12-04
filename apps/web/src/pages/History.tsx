import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DIFFICULTY_INFO, MODE_INFO, QUESTION_CATEGORIES, TF_OPTIONS } from '@animearena/shared';
import { Alert, Button, Card, EmptyState, PageTitle, Pill, Spinner } from '../components/ui';
import { Avatar, PlayerLink } from '../components/identity';
import { errorText, get } from '../lib/api';
import { cx, dateTime, num, RESULT_COLOR, RESULT_LABEL, secs } from '../lib/format';

export function HistoryPage() {
  const [matches, setMatches] = useState<any[] | null>(null);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async (p: number) => {
    setBusy(true);
    try {
      const r = await get<{ matches: any[] }>(`/api/stats/history?page=${p}`);
      setMatches((m) => (p === 0 ? r.matches : [...(m ?? []), ...r.matches]));
      setMore(r.matches.length === 20);
      setPage(p);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load(0);
  }, []);

  return (
    <div>
      <PageTitle title="Historial de partidas" subtitle="Revisa cada partida, tus respuestas y las soluciones." />
      {matches === null ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : matches.length === 0 ? (
        <Card><EmptyState icon="📜" title="Todavía no has completado ninguna partida"><Link to="/jugar" className="font-bold text-violet-300">Jugar ahora</Link></EmptyState></Card>
      ) : (
        <div className="space-y-2">
          {matches.map((m) => {
            const info = MODE_INFO[m.mode as keyof typeof MODE_INFO];
            const d = DIFFICULTY_INFO[m.difficulty as keyof typeof DIFFICULTY_INFO];
            return (
              <Link key={m.id} to={`/historial/${m.id}`} className="block rounded-2xl border border-white/10 bg-ink-850 p-4 transition hover:border-white/25" data-testid="history-row">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-12 text-center">
                    <div className="text-2xl font-black">{m.final_position}º</div>
                    <div className="text-[10px] text-slate-500">de {m.player_count}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{info?.icon} {info?.name}</span>
                      <span className="text-xs font-bold" style={{ color: d?.color }}>{d?.label}</span>
                      {m.ranked && <Pill color="#facc15">Clasificatoria</Pill>}
                      {m.include_manga && <Pill color="#f472b6">Manga</Pill>}
                    </div>
                    <div className="truncate text-xs text-slate-400">{m.animeTitles.join(', ')} · {dateTime(m.ended_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-black tabular-nums">{num(m.score)} pts</div>
                    <div className="text-xs text-slate-400">{m.correct}/{m.rounds} aciertos</div>
                  </div>
                  <div className="w-24 text-right">
                    <div className={cx('font-bold', RESULT_COLOR[m.result])}>{RESULT_LABEL[m.result]}</div>
                    <div className="text-xs text-slate-400">
                      +{m.xp_gained} XP
                      {m.ranked && m.mmr_after != null && m.mmr_after !== m.mmr_before && (
                        <span className={m.mmr_after > m.mmr_before ? 'ml-1 text-emerald-400' : 'ml-1 text-rose-400'}>{m.mmr_after > m.mmr_before ? '+' : ''}{m.mmr_after - m.mmr_before}</span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
          {more && (
            <div className="pt-2 text-center">
              <Button variant="ghost" loading={busy} onClick={() => load(page + 1)}>Cargar más</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MatchDetailPage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    get(`/api/stats/match/${id}`).then(setData).catch((e) => setError(errorText(e)));
  }, [id]);
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <div className="grid place-items-center py-16"><Spinner /></div>;
  const { match, players, rounds } = data;
  const info = MODE_INFO[match.mode as keyof typeof MODE_INFO];
  return (
    <div className="space-y-4">
      <PageTitle title={`${info.icon} ${info.name}`} subtitle={`${DIFFICULTY_INFO[match.difficulty as keyof typeof DIFFICULTY_INFO].label} · ${match.rounds} preguntas · ${dateTime(match.ended_at)}`} right={<Link to="/historial" className="text-sm font-bold text-violet-300">← Historial</Link>} />
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-left text-xs uppercase text-slate-500">
            <tr><th className="px-4 py-2">#</th><th>Jugador</th><th className="text-right">Puntos</th><th className="text-right">Aciertos</th><th className="text-right">T. medio</th><th className="px-4 text-right">Resultado</th></tr>
          </thead>
          <tbody>
            {players.map((p: any) => (
              <tr key={p.username} className="border-t border-white/5">
                <td className="px-4 py-2 font-black">{p.final_position}</td>
                <td><div className="flex items-center gap-2"><Avatar url={p.avatar_url} size="xs" name={p.username} /><PlayerLink username={p.username} className="font-bold" /></div></td>
                <td className="text-right font-bold tabular-nums">{num(p.score)}</td>
                <td className="text-right tabular-nums">{p.correct}/{p.answered}</td>
                <td className="text-right tabular-nums">{secs(p.avg_ms)}</td>
                <td className={cx('px-4 text-right font-bold', RESULT_COLOR[p.result])}>{RESULT_LABEL[p.result]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <h2 className="font-display text-xl font-black">Preguntas</h2>
      <div className="space-y-3">
        {rounds.map((r: any) => <RoundReview key={r.round_no} r={r} />)}
      </div>
    </div>
  );
}

function RoundReview({ r }: { r: any }) {
  const shown = r.shown;
  const sol = r.solution;
  const ans = r.answer;
  const textOf = (id: string) => shown.options?.find((o: any) => o.id === id)?.text ?? TF_OPTIONS.find((o) => o.id === id)?.text ?? id;
  const itemText = (id: string) => shown.items?.find((o: any) => o.id === id)?.text ?? id;
  const leftText = (id: string) => shown.left?.find((o: any) => o.id === id)?.text ?? id;
  const rightText = (id: string) => shown.right?.find((o: any) => o.id === id)?.text ?? id;
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-white/10 px-2 py-0.5 font-bold">#{r.round_no}</span>
        <span className="text-slate-400">{QUESTION_CATEGORIES[shown.category] ?? shown.category}</span>
        <span className={cx('ml-auto font-bold', r.correct ? 'text-emerald-400' : r.partial > 0 ? 'text-amber-300' : 'text-rose-400')}>
          {ans == null ? 'Sin respuesta' : r.correct ? '✓ Correcta' : r.partial > 0 ? `◐ ${Math.round(r.partial * 100)} %` : '✗ Incorrecta'} · +{num(r.points ?? 0)} · {secs(r.ms)}
        </span>
      </div>
      <p className="font-bold">{shown.prompt}</p>
      {shown.statements && <ol className="mt-1 list-decimal pl-5 text-sm text-slate-300">{shown.statements.map((s: string) => <li key={s}>{s}</li>)}</ol>}
      {shown.clues && <p className="mt-1 text-xs text-slate-400">Pistas: {shown.clues.join(' · ')}</p>}
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div className="rounded-xl bg-emerald-500/10 p-3">
          <div className="text-xs font-bold uppercase text-emerald-300">Solución</div>
          {sol.correctOptionId && <div>{textOf(sol.correctOptionId)}</div>}
          {sol.correctOrder && <ol className="list-decimal pl-5">{sol.correctOrder.map((id: string) => <li key={id}>{itemText(id)}</li>)}</ol>}
          {sol.correctPairs && <ul>{Object.entries(sol.correctPairs).map(([l, rr]) => <li key={l}>{leftText(l)} → {rightText(rr as string)}</li>)}</ul>}
        </div>
        <div className="rounded-xl bg-white/5 p-3">
          <div className="text-xs font-bold uppercase text-slate-400">Tu respuesta</div>
          {ans == null && <div className="text-slate-500">—</div>}
          {ans?.kind === 'option' && <div>{textOf(ans.optionId)}</div>}
          {ans?.kind === 'order' && <ol className="list-decimal pl-5">{ans.order.map((id: string) => <li key={id}>{itemText(id)}</li>)}</ol>}
          {ans?.kind === 'match' && <ul>{Object.entries(ans.pairs).map(([l, rr]) => <li key={l}>{leftText(l)} → {rightText(rr as string)}</li>)}</ul>}
        </div>
      </div>
      <p className="mt-3 whitespace-pre-line text-sm text-slate-300">{sol.explanation}</p>
      <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500">
        <span>Fuente: {sol.source}</span>
        {sol.reference && <span>· {sol.reference}</span>}
        <span>· {r.correct_count}/{r.answer_count} jugadores acertaron</span>
      </div>
    </Card>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { DIFFICULTY_INFO, MODE_INFO, QUESTION_CATEGORIES, type AnswerPayload, type ClientQuestion, type RevealPayload } from '@animearena/shared';
import { Button, useToast } from '../components/ui';
import { cx } from '../lib/format';
import { useCountdown } from './useRoom';
import type { RoomState } from './useRoom';

const LETTERS = ['A', 'B', 'C', 'D'];
const OPTION_COLORS = ['from-rose-500/25', 'from-sky-500/25', 'from-amber-500/25', 'from-emerald-500/25'];

export function TimerBar({ deadline, duration }: { deadline: number; duration: number }) {
  const left = useCountdown(deadline);
  const frac = Math.max(0, Math.min(1, left / duration));
  const urgent = left < 3000;
  return (
    <div className="flex items-center gap-3" aria-label="Tiempo restante">
      <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={cx('h-full rounded-full', urgent ? 'bg-rose-500' : 'bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500')} style={{ width: `${frac * 100}%`, transition: 'width 100ms linear' }} />
      </div>
      <span className={cx('w-12 text-right font-mono text-xl font-black tabular-nums', urgent && 'animate-pulse text-rose-400')} data-testid="timer">
        {Math.ceil(left / 1000)}
      </span>
    </div>
  );
}

export function QuestionHeader({ q, mode }: { q: ClientQuestion; mode: RoomState['config']['mode'] }) {
  const d = DIFFICULTY_INFO[q.difficulty];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
      <span className="rounded-md bg-white/10 px-2 py-1" data-testid="round-counter">
        Pregunta {q.roundNo}/{q.total}
      </span>
      <span className="rounded-md px-2 py-1" style={{ background: `${d.color}22`, color: d.color }}>{d.label}</span>
      <span className="rounded-md bg-white/5 px-2 py-1 text-slate-300">{MODE_INFO[mode].icon} {MODE_INFO[mode].name}</span>
      {q.animeTitle && mode !== 'which_anime' && <span className="rounded-md bg-violet-500/15 px-2 py-1 text-violet-300">{q.animeTitle}</span>}
      <span className="rounded-md bg-white/5 px-2 py-1 text-slate-400">{QUESTION_CATEGORIES[q.category] ?? q.category}</span>
    </div>
  );
}

/** Interactive question. When `reveal` is given it shows the solution instead (read-only). */
export function QuestionView({ state, onAnswer, reveal, me }: { state: RoomState; onAnswer: (a: AnswerPayload) => Promise<void>; reveal?: RevealPayload | null; me: string }) {
  const q = state.question!;
  const toast = useToast();
  const locked = !!state.myAnswer || !!reveal;
  const myPlayer = state.players.find((p) => p.id === me);
  const spectator = !!myPlayer?.eliminated || !!myPlayer?.abandoned || !myPlayer;
  const [sending, setSending] = useState(false);

  const send = async (a: AnswerPayload) => {
    if (locked || sending || spectator) return;
    setSending(true);
    try {
      await onAnswer(a);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <QuestionHeader q={q} mode={state.config.mode} />
      {!reveal && <TimerBar deadline={q.deadline} duration={q.durationMs} />}

      <motion.div key={q.roundNo} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-white/10 bg-ink-850 p-5">
        {q.clues && q.clues.length > 0 && <Clues clues={q.clues} total={q.totalClues ?? q.clues.length} />}
        <h2 className="text-xl font-black leading-snug sm:text-2xl" data-testid="question-prompt">{q.prompt}</h2>
        {q.statements && (
          <ol className="mt-4 space-y-2">
            {q.statements.map((s, i) => (
              <li key={i} className="flex gap-3 rounded-xl bg-white/5 p-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-violet-600 font-black">{i + 1}</span>
                <span className="font-semibold">{s}</span>
              </li>
            ))}
          </ol>
        )}
      </motion.div>

      {spectator && !reveal && <p className="text-center text-sm text-slate-400">👀 Estás eliminado: sigues la partida como espectador.</p>}

      {q.options && <Options q={q} chosen={state.myAnswer} reveal={reveal} disabled={locked || sending || spectator} onPick={(id) => send({ kind: 'option', optionId: id })} me={me} />}
      {q.items && <OrderInput q={q} chosen={state.myAnswer} reveal={reveal} disabled={locked || sending || spectator} onSubmit={(order) => send({ kind: 'order', order })} me={me} />}
      {q.left && q.right && <MatchInput q={q} chosen={state.myAnswer} reveal={reveal} disabled={locked || sending || spectator} onSubmit={(pairs) => send({ kind: 'match', pairs })} me={me} />}

      {!reveal && state.myAnswer && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center text-sm font-semibold text-emerald-300" data-testid="answer-locked">
          ✔ Respuesta enviada y bloqueada · {state.answered.count}/{state.answered.expected} han respondido
        </motion.p>
      )}
      {!reveal && !state.myAnswer && !spectator && <p className="text-center text-xs text-slate-500">{state.answered.count}/{state.answered.expected} han respondido · no podrás cambiar tu respuesta</p>}
    </div>
  );
}

function Clues({ clues, total }: { clues: string[]; total: number }) {
  return (
    <div className="mb-4 space-y-2">
      <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
        Pistas {clues.length}/{total} <span className="normal-case text-slate-500">· responder antes da más puntos</span>
      </div>
      <AnimatePresence initial={false}>
        {clues.map((c, i) => (
          <motion.div key={i} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="flex gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-sm">
            <span className="font-black text-amber-300">#{i + 1}</span>
            <span>{c}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Options({ q, chosen, reveal, disabled, onPick, me }: { q: ClientQuestion; chosen: AnswerPayload | null; reveal?: RevealPayload | null; disabled: boolean; onPick: (id: string) => void; me: string }) {
  const mine = chosen?.kind === 'option' ? chosen.optionId : reveal?.answers.find((a) => a.userId === me)?.choice?.kind === 'option' ? (reveal.answers.find((a) => a.userId === me)!.choice as any).optionId : null;
  const total = reveal?.optionCounts ? Object.values(reveal.optionCounts).reduce((a, b) => a + b, 0) : 0;

  useEffect(() => {
    if (disabled) return;
    const h = (e: KeyboardEvent) => {
      const i = ['1', '2', '3', '4'].indexOf(e.key);
      const k = ['a', 'b', 'c', 'd'].indexOf(e.key.toLowerCase());
      const idx = i >= 0 ? i : k;
      if (idx >= 0 && q.options![idx]) onPick(q.options![idx].id);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [disabled, q.options, onPick]);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {q.options!.map((o, i) => {
        const isMine = mine === o.id;
        const isCorrect = reveal?.correctOptionId === o.id;
        const count = reveal?.optionCounts?.[o.id] ?? 0;
        return (
          <motion.button
            key={o.id}
            whileTap={disabled ? undefined : { scale: 0.97 }}
            onClick={() => onPick(o.id)}
            disabled={disabled}
            data-testid="option"
            data-option-id={o.id}
            className={cx(
              'relative flex min-h-[64px] items-center gap-3 overflow-hidden rounded-2xl border bg-gradient-to-br to-transparent p-4 text-left font-bold transition',
              OPTION_COLORS[i],
              !reveal && !disabled && 'hover:-translate-y-0.5 hover:border-white/30',
              !reveal && isMine && 'border-violet-400 ring-2 ring-violet-400',
              !reveal && !isMine && 'border-white/10',
              reveal && isCorrect && 'border-emerald-400 bg-emerald-500/20 ring-2 ring-emerald-400',
              reveal && !isCorrect && isMine && 'animate-shake border-rose-500 bg-rose-500/20',
              reveal && !isCorrect && !isMine && 'border-white/5 opacity-50',
              disabled && !reveal && !isMine && 'opacity-60',
            )}
          >
            {reveal && total > 0 && <span className="absolute inset-y-0 left-0 bg-white/5" style={{ width: `${(count / total) * 100}%` }} />}
            <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-black/30 font-black">{LETTERS[i]}</span>
            <span className="relative flex-1">{o.text}</span>
            {reveal && <span className="relative text-xs font-semibold text-slate-300">{count}</span>}
            {reveal && isCorrect && <span className="relative text-xl">✓</span>}
            {reveal && !isCorrect && isMine && <span className="relative text-xl">✗</span>}
          </motion.button>
        );
      })}
    </div>
  );
}

function OrderInput({ q, chosen, reveal, disabled, onSubmit, me }: { q: ClientQuestion; chosen: AnswerPayload | null; reveal?: RevealPayload | null; disabled: boolean; onSubmit: (order: string[]) => void; me: string }) {
  const items = q.items!;
  const myReveal = reveal?.answers.find((a) => a.userId === me)?.choice;
  const lockedOrder = chosen?.kind === 'order' ? chosen.order : myReveal?.kind === 'order' ? myReveal.order : null;
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => setOrder([]), [q.roundNo]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i.text])), [items]);
  const shown = lockedOrder ?? order;

  if (reveal) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <OrderColumn title="Orden correcto" ids={reveal.correctOrder ?? []} byId={byId} good />
        <OrderColumn title="Tu orden" ids={lockedOrder ?? []} byId={byId} compare={reveal.correctOrder} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">Toca los elementos en orden, del primero al último. Toca uno ya elegido para quitarlo.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((it) => {
          const pos = shown.indexOf(it.id);
          return (
            <button
              key={it.id}
              disabled={disabled}
              data-testid="order-item"
              onClick={() => setOrder((o) => (pos >= 0 ? o.filter((x) => x !== it.id) : [...o, it.id]))}
              className={cx('flex items-center gap-3 rounded-xl border p-3 text-left font-semibold transition', pos >= 0 ? 'border-violet-400 bg-violet-500/15' : 'border-white/10 hover:border-white/30')}
            >
              <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-full font-black', pos >= 0 ? 'bg-violet-600' : 'bg-white/10 text-slate-500')}>{pos >= 0 ? pos + 1 : '·'}</span>
              {it.text}
            </button>
          );
        })}
      </div>
      {!lockedOrder && (
        <Button className="w-full" disabled={disabled || order.length !== items.length} onClick={() => onSubmit(order)} data-testid="submit-order">
          Confirmar orden
        </Button>
      )}
    </div>
  );
}

function OrderColumn({ title, ids, byId, good, compare }: { title: string; ids: string[]; byId: Map<string, string>; good?: boolean; compare?: string[] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-ink-850 p-3">
      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">{title}</div>
      {ids.length === 0 && <p className="text-sm text-slate-500">Sin respuesta</p>}
      <ol className="space-y-1.5">
        {ids.map((id, i) => {
          const ok = good || compare?.[i] === id;
          return (
            <li key={id} className={cx('flex gap-2 rounded-lg px-2 py-1.5 text-sm', ok ? 'bg-emerald-500/15 text-emerald-100' : 'bg-rose-500/15 text-rose-100')}>
              <b>{i + 1}.</b> {byId.get(id)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function MatchInput({ q, chosen, reveal, disabled, onSubmit, me }: { q: ClientQuestion; chosen: AnswerPayload | null; reveal?: RevealPayload | null; disabled: boolean; onSubmit: (pairs: Record<string, string>) => void; me: string }) {
  const left = q.left!;
  const right = q.right!;
  const myReveal = reveal?.answers.find((a) => a.userId === me)?.choice;
  const locked = chosen?.kind === 'match' ? chosen.pairs : myReveal?.kind === 'match' ? myReveal.pairs : null;
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    setPairs({});
    setActive(null);
  }, [q.roundNo]);
  const shown = locked ?? pairs;
  const colorOf = (l: string) => ['#f472b6', '#38bdf8', '#facc15', '#4ade80'][left.findIndex((x) => x.id === l)];
  const rightOwner = (r: string) => Object.entries(shown).find(([, v]) => v === r)?.[0];

  const pickRight = (r: string) => {
    if (!active || disabled || locked) return;
    setPairs((p) => {
      const next = { ...p };
      for (const k of Object.keys(next)) if (next[k] === r) delete next[k];
      next[active] = r;
      return next;
    });
    setActive(null);
  };

  return (
    <div className="space-y-3">
      {!reveal && <p className="text-sm text-slate-400">Toca un elemento de la izquierda y después su pareja de la derecha.</p>}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          {left.map((l) => {
            const paired = shown[l.id];
            const correct = reveal?.correctPairs?.[l.id];
            const ok = reveal ? paired === correct : null;
            return (
              <button
                key={l.id}
                disabled={disabled || !!locked}
                data-testid="match-left"
                onClick={() => setActive(active === l.id ? null : l.id)}
                className={cx('w-full rounded-xl border p-3 text-left text-sm font-bold', active === l.id ? 'ring-2 ring-white' : '', ok === true && 'bg-emerald-500/15', ok === false && 'bg-rose-500/15')}
                style={{ borderColor: paired || active === l.id ? colorOf(l.id) : 'rgba(255,255,255,.1)' }}
              >
                {l.text}
                {reveal && correct && <span className="mt-1 block text-xs font-normal text-emerald-300">→ {right.find((r) => r.id === correct)?.text}</span>}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {right.map((r) => {
            const owner = rightOwner(r.id);
            return (
              <button key={r.id} disabled={disabled || !!locked || !active} data-testid="match-right" onClick={() => pickRight(r.id)} className="w-full rounded-xl border p-3 text-left text-sm font-bold disabled:cursor-default" style={{ borderColor: owner ? colorOf(owner) : 'rgba(255,255,255,.1)', background: owner ? `${colorOf(owner)}1a` : undefined }}>
                {r.text}
              </button>
            );
          })}
        </div>
      </div>
      {!locked && !reveal && (
        <Button className="w-full" disabled={disabled || Object.keys(pairs).length !== left.length} onClick={() => onSubmit(pairs)} data-testid="submit-match">
          Confirmar parejas
        </Button>
      )}
    </div>
  );
}

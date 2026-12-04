import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnswerPayload, ClientQuestion, FinalPlayerResult, RevealPayload, RoomConfig, RoomPhase, RoomPlayer, RoomStateSnapshot, RoundResultRow } from '@animearena/shared';
import { emitAck, getSocket, hintServerNow, serverNow } from '../lib/socket';

export interface RoomState {
  code: string;
  hostId: string;
  config: RoomConfig;
  animeTitles: Record<string, string>;
  phase: RoomPhase;
  players: RoomPlayer[];
  roundNo: number;
  totalRounds: number;
  question: ClientQuestion | null;
  myAnswer: AnswerPayload | null;
  reveal: RevealPayload | null;
  leaderboard: RoundResultRow[] | null;
  isLastRound: boolean;
  final: FinalPlayerResult[] | null;
  phaseEndsAt: number | null;
  matchId: string | null;
  answered: { count: number; expected: number };
}

export type ConnStatus = 'connecting' | 'joined' | 'reconnecting' | 'error' | 'kicked' | 'closed';

function fromSnapshot(s: RoomStateSnapshot): RoomState {
  return {
    code: s.code,
    hostId: s.hostId,
    config: s.config,
    animeTitles: s.animeTitles ?? {},
    phase: s.phase,
    players: s.players,
    roundNo: s.roundNo,
    totalRounds: s.totalRounds,
    question: s.question,
    myAnswer: s.myAnswer,
    reveal: s.reveal,
    leaderboard: s.leaderboard,
    isLastRound: false,
    final: s.final,
    phaseEndsAt: s.phaseEndsAt,
    matchId: s.matchId,
    answered: { count: s.players.filter((p) => p.answered).length, expected: s.players.filter((p) => !p.abandoned && !p.eliminated).length },
  };
}

/**
 * Keeps the client in sync with the server-authoritative room. Every (re)connection re-joins the room and
 * receives a full snapshot, so a dropped connection recovers the exact phase, question and own answer.
 */
export function useRoom(code: string) {
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const stateRef = useRef<RoomState | null>(null);
  stateRef.current = state;

  useEffect(() => {
    const s = getSocket();
    let alive = true;
    const join = async () => {
      try {
        const snap = await emitAck<RoomStateSnapshot>('room:join', { code });
        if (!alive) return;
        hintServerNow(snap.serverNow);
        setState(fromSnapshot(snap));
        setStatus('joined');
        setError('');
      } catch (e) {
        if (!alive) return;
        setStatus('error');
        setError((e as Error).message);
      }
    };
    const onConnect = () => void join();
    const onDisconnect = () => alive && setStatus((st) => (st === 'joined' ? 'reconnecting' : st));
    const patch = (fn: (st: RoomState) => RoomState) => setState((st) => (st ? fn(st) : st));

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('room:state', (snap) => {
      hintServerNow(snap.serverNow);
      setState(fromSnapshot(snap));
    });
    s.on('room:players', (p) => patch((st) => ({ ...st, players: p.players, hostId: p.hostId })));
    s.on('room:config', (c) => patch((st) => ({ ...st, config: c.config, animeTitles: c.animeTitles })));
    s.on('game:countdown', (p) => {
      hintServerNow(p.serverNow);
      patch((st) => ({ ...st, phase: 'countdown', phaseEndsAt: p.endsAt, matchId: p.matchId, totalRounds: p.totalRounds, final: null, leaderboard: null, reveal: null, question: null, roundNo: 0 }));
    });
    s.on('game:question', (q) => {
      hintServerNow(q.serverNow);
      patch((st) => ({
        ...st,
        phase: 'question',
        question: q,
        roundNo: q.roundNo,
        totalRounds: q.total,
        myAnswer: null,
        reveal: null,
        phaseEndsAt: q.deadline,
        answered: { count: 0, expected: st.players.filter((p) => !p.abandoned && !p.eliminated).length },
      }));
    });
    s.on('game:clue', (c) => patch((st) => (st.question && st.question.roundNo === c.roundNo ? { ...st, question: { ...st.question, clues: c.clues } } : st)));
    s.on('game:answered', (a) => patch((st) => ({ ...st, answered: { count: a.count, expected: a.expected }, players: st.players.map((p) => (p.id === a.userId ? { ...p, answered: true } : p)) })));
    s.on('game:reveal', (r) => {
      hintServerNow(r.serverNow);
      patch((st) => ({ ...st, phase: 'reveal', reveal: r, phaseEndsAt: r.phaseEndsAt }));
    });
    s.on('game:leaderboard', (l) => {
      hintServerNow(l.serverNow);
      patch((st) => ({ ...st, phase: 'leaderboard', leaderboard: l.rows, phaseEndsAt: l.phaseEndsAt, isLastRound: l.isLast }));
    });
    s.on('game:final', (f) => patch((st) => ({ ...st, phase: 'finished', final: f.results, matchId: f.matchId, phaseEndsAt: null })));
    s.on('room:kicked', (k) => {
      setStatus('kicked');
      setMessage(k.reason);
    });
    s.on('room:closed', () => setStatus((st) => (st === 'kicked' ? st : 'closed')));
    s.on('room:error', (e) => setMessage(e.message));

    if (s.connected) void join();

    return () => {
      alive = false;
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      for (const ev of ['room:state', 'room:players', 'room:config', 'game:countdown', 'game:question', 'game:clue', 'game:answered', 'game:reveal', 'game:leaderboard', 'game:final', 'room:kicked', 'room:closed', 'room:error'] as const) s.off(ev);
    };
  }, [code]);

  const answer = useCallback(async (payload: AnswerPayload) => {
    const st = stateRef.current;
    if (!st?.question) return;
    setState((x) => (x ? { ...x, myAnswer: payload } : x)); // optimistic lock
    try {
      await emitAck('game:answer', { roundNo: st.question.roundNo, answer: payload });
    } catch (e) {
      const msg = (e as Error).message;
      // keep the lock if the server already has our answer; unlock otherwise
      if (!/Ya has respondido/.test(msg)) setState((x) => (x && x.question?.roundNo === st.question!.roundNo ? { ...x, myAnswer: null } : x));
      throw e;
    }
  }, []);

  return { state, status, error, message, setMessage, answer };
}

/** Milliseconds left until a server timestamp, re-rendering ~10 times per second. */
export function useCountdown(endsAt: number | null | undefined) {
  const [left, setLeft] = useState(() => (endsAt ? Math.max(0, endsAt - serverNow()) : 0));
  useEffect(() => {
    if (!endsAt) return setLeft(0);
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      if (t - last > 90) {
        last = t;
        setLeft(Math.max(0, endsAt - serverNow()));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [endsAt]);
  return left;
}

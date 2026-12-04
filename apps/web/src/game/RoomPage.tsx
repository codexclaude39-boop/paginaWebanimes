import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Card, Modal, Spinner } from '../components/ui';
import { useAuth } from '../lib/auth';
import { emitAck } from '../lib/socket';
import { Lobby } from './Lobby';
import { Countdown, FinalResults, PlayersStrip, RevealBanner, RoundLeaderboard } from './Phases';
import { QuestionView } from './QuestionView';
import { useRoom } from './useRoom';

let pendingLeave: { code: string; timer: ReturnType<typeof setTimeout> } | null = null;

export function RoomPage() {
  const { code = '' } = useParams();
  const upper = code.toUpperCase();
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const { state, status, error, message, setMessage, answer } = useRoom(upper);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const me = user!.id;
  const inMatch = !!state && ['countdown', 'question', 'reveal', 'leaderboard'].includes(state.phase);
  const myMember = state?.players.find((p) => p.id === me);
  const leftRef = useRef(false);

  // warn before closing the tab mid-match (leaving = abandon after the grace period)
  useEffect(() => {
    if (!inMatch) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [inMatch]);

  // refresh the profile (XP, streak, rank) when results arrive
  useEffect(() => {
    if (state?.phase === 'finished') void refresh();
  }, [state?.phase, refresh]);

  // Leaving the page through navigation counts as leaving the room. The leave is deferred a moment so a
  // remount of the same room (React StrictMode, fast refresh) cancels it instead of closing the room.
  useEffect(() => {
    // joining any room already makes the server leave the previous one, so a pending leave is obsolete
    if (pendingLeave) {
      clearTimeout(pendingLeave.timer);
      pendingLeave = null;
    }
    return () => {
      if (leftRef.current) return;
      const timer = setTimeout(() => {
        pendingLeave = null;
        void emitAck('room:leave').catch(() => {});
      }, 250);
      pendingLeave = { code: upper, timer };
    };
  }, [upper]);

  const leave = useCallback(async () => {
    leftRef.current = true;
    await emitAck('room:leave').catch(() => {});
    nav('/');
  }, [nav]);

  if (status === 'kicked' || status === 'closed') {
    return (
      <Card className="mx-auto max-w-md text-center">
        <div className="text-4xl">{status === 'kicked' ? '🚪' : '🏯'}</div>
        <h1 className="mt-2 text-xl font-black">{status === 'kicked' ? 'Te han expulsado' : 'La sala se ha cerrado'}</h1>
        <p className="mt-1 text-sm text-slate-400">{message || 'Puedes crear otra o unirte a una nueva.'}</p>
        <Link to="/" className="mt-4 inline-block font-bold text-violet-300">Volver al inicio</Link>
      </Card>
    );
  }
  if (status === 'error') {
    return (
      <Card className="mx-auto max-w-md space-y-3 text-center">
        <h1 className="text-xl font-black">No puedes entrar en la sala {upper}</h1>
        <Alert>{error}</Alert>
        <Link to="/" className="inline-block font-bold text-violet-300">Volver al inicio</Link>
      </Card>
    );
  }
  if (!state) {
    return (
      <div className="grid place-items-center py-24">
        <Spinner className="h-8 w-8" />
        <p className="mt-3 text-sm text-slate-400">Conectando con la sala {upper}…</p>
      </div>
    );
  }

  return (
    <div>
      {status === 'reconnecting' && (
        <div className="mb-3"><Alert kind="warn">Conexión perdida. Reconectando… tu partida sigue en curso.</Alert></div>
      )}
      {message && (
        <div className="mb-3" onClick={() => setMessage('')}><Alert kind="info">{message}</Alert></div>
      )}

      {state.phase === 'lobby' && <Lobby state={state} me={me} onLeave={leave} />}
      {state.phase === 'countdown' && <Countdown endsAt={state.phaseEndsAt} />}
      {(state.phase === 'question' || state.phase === 'reveal') && state.question && (
        <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
          <div className="space-y-4">
            <QuestionView state={state} me={me} onAnswer={answer} reveal={state.phase === 'reveal' ? state.reveal : null} />
            {state.phase === 'reveal' && state.reveal && <RevealBanner state={state} me={me} />}
          </div>
          <aside className="space-y-3">
            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                <span>Sala {state.code}</span>
                <button className="text-rose-300 hover:text-rose-200" onClick={() => setConfirmLeave(true)}>Abandonar</button>
              </div>
              <PlayersStrip state={state} me={me} />
            </Card>
          </aside>
        </div>
      )}
      {state.phase === 'leaderboard' && (
        <div className="mx-auto max-w-3xl">
          <RoundLeaderboard state={state} me={me} />
          <div className="mt-4 text-center">
            <button className="text-xs text-slate-500 hover:text-rose-300" onClick={() => setConfirmLeave(true)}>Abandonar partida</button>
          </div>
        </div>
      )}
      {state.phase === 'finished' && <FinalResults state={state} me={me} onLeave={leave} />}

      {inMatch && myMember?.abandoned && <Alert>Has abandonado esta partida.</Alert>}

      <Modal open={confirmLeave} onClose={() => setConfirmLeave(false)} title="¿Abandonar la partida?">
        <p className="text-sm text-slate-300">Si abandonas una partida en curso cuenta como abandono: no recibes XP, no cuenta para tu racha y en clasificatorias pierdes MMR.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmLeave(false)}>Seguir jugando</Button>
          <Button variant="danger" onClick={leave}>Abandonar</Button>
        </div>
      </Modal>
    </div>
  );
}

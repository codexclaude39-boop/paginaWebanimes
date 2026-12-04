import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { RankInfo } from '@animearena/shared';
import { Button, Card, EmptyState, PageTitle, useToast } from '../components/ui';
import { Avatar, PlayerLink, RankBadge } from '../components/identity';
import { del, errorText, get, post } from '../lib/api';

interface Friend {
  id: string;
  username: string;
  avatarUrl: string | null;
  level: number;
  rank: RankInfo;
  status: 'pending' | 'accepted';
  outgoing: boolean;
  online: boolean;
  roomCode: string | null;
}

export function FriendsPage() {
  const toast = useToast();
  const [list, setList] = useState<Friend[] | null>(null);
  const [name, setName] = useState('');
  const [results, setResults] = useState<{ id: string; username: string; avatarUrl: string | null; rank: RankInfo }[]>([]);
  const load = () => get<{ friends: Friend[] }>('/api/users/friends').then((r) => setList(r.friends)).catch(() => setList([]));
  useEffect(() => {
    void load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (name.trim().length < 2) return setResults([]);
    const t = setTimeout(() => get(`/api/users/search?q=${encodeURIComponent(name.trim())}`).then((r) => setResults(r.users)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [name]);

  const request = async (username: string) => {
    try {
      const r = await post('/api/users/friends/request', { username });
      toast(r.status === 'accepted' ? `Ahora eres amigo de ${username}` : `Solicitud enviada a ${username}`, 'success');
      setName('');
      await load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) void request(name.trim());
  };

  const accepted = list?.filter((f) => f.status === 'accepted') ?? [];
  const incoming = list?.filter((f) => f.status === 'pending' && !f.outgoing) ?? [];
  const outgoing = list?.filter((f) => f.status === 'pending' && f.outgoing) ?? [];

  return (
    <div className="space-y-4">
      <PageTitle title="Amigos" subtitle="Ve quién está conectado y únete a su sala." />
      <Card>
        <form onSubmit={submit} className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Buscar jugador por nombre…" aria-label="Buscar jugador" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 outline-none focus:border-violet-500" />
          <Button type="submit">Añadir</Button>
        </form>
        {results.length > 0 && (
          <ul className="mt-2 divide-y divide-white/5">
            {results.map((u) => (
              <li key={u.id} className="flex items-center gap-2 py-2">
                <Avatar url={u.avatarUrl} size="xs" name={u.username} />
                <PlayerLink username={u.username} className="flex-1 font-semibold" />
                <RankBadge rank={u.rank} compact />
                <Button variant="ghost" className="px-3 py-1" onClick={() => request(u.username)}>Añadir</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {incoming.length > 0 && (
        <Card>
          <h2 className="mb-2 font-bold">Solicitudes recibidas</h2>
          {incoming.map((f) => (
            <div key={f.id} className="flex items-center gap-2 py-1.5">
              <Avatar url={f.avatarUrl} size="sm" name={f.username} />
              <PlayerLink username={f.username} className="flex-1 font-semibold" />
              <Button variant="success" className="px-3 py-1" onClick={() => post('/api/users/friends/accept', { userId: f.id }).then(load).catch((e) => toast(errorText(e), 'error'))}>Aceptar</Button>
              <Button variant="ghost" className="px-3 py-1" onClick={() => del(`/api/users/friends/${f.id}`).then(load)}>Rechazar</Button>
            </div>
          ))}
        </Card>
      )}
      <Card>
        <h2 className="mb-2 font-bold">Tus amigos ({accepted.length})</h2>
        {list === null ? null : accepted.length === 0 ? (
          <EmptyState icon="🤝" title="Aún no tienes amigos añadidos" />
        ) : (
          <ul className="divide-y divide-white/5">
            {accepted.map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2">
                <Avatar url={f.avatarUrl} size="sm" name={f.username} dim={!f.online} />
                <div className="min-w-0 flex-1">
                  <PlayerLink username={f.username} className="font-semibold" />
                  <div className="text-xs">{f.online ? <span className="text-emerald-400">● En línea</span> : <span className="text-slate-500">Desconectado</span>}</div>
                </div>
                <RankBadge rank={f.rank} compact />
                {f.roomCode && <Link to={`/sala/${f.roomCode}`} className="rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">Unirse</Link>}
                <button className="text-xs text-slate-500 hover:text-rose-300" onClick={() => del(`/api/users/friends/${f.id}`).then(load)}>Eliminar</button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {outgoing.length > 0 && (
        <Card>
          <h2 className="mb-2 font-bold">Solicitudes enviadas</h2>
          {outgoing.map((f) => (
            <div key={f.id} className="flex items-center gap-2 py-1.5 text-sm">
              <PlayerLink username={f.username} className="flex-1" />
              <button className="text-xs text-slate-500 hover:text-rose-300" onClick={() => del(`/api/users/friends/${f.id}`).then(load)}>Cancelar</button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

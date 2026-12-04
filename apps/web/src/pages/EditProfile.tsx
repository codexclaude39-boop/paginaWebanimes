import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, PageTitle, Pill, Spinner, Tabs, useToast } from '../components/ui';
import { Avatar, LevelChip, RankBadge } from '../components/identity';
import { api, errorText, get, patch } from '../lib/api';
import { useAuth, type Me } from '../lib/auth';
import { coverStyle, useCatalog } from '../lib/catalog';
import { cx } from '../lib/format';
import type { AnimeRow } from './Play';

interface OwnedCosmetic {
  kind: 'avatar' | 'frame' | 'badge' | 'title' | 'cover';
  key: string;
  name: string;
  description: string;
  style: Record<string, any> | null;
  unlock_rule: string;
  owned: boolean;
}
interface Customization {
  cosmetics: OwnedCosmetic[];
  gallery: { id: string; kind: 'avatar' | 'cover'; url: string; name: string; license: string; attribution: string; anime_title: string | null }[];
  uploads: { id: string; kind: 'avatar' | 'cover'; url: string }[];
}

type Tab = 'avatar' | 'cover' | 'frame' | 'title' | 'badges' | 'info';

export function EditProfilePage() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const catalog = useCatalog();
  const [data, setData] = useState<Customization | null>(null);
  const [tab, setTab] = useState<Tab>('avatar');
  const [animes, setAnimes] = useState<AnimeRow[]>([]);
  const [info, setInfo] = useState({ bio: user!.bio ?? '', favoriteCharacter: user!.favoriteCharacter ?? '', favoriteAnimeId: user!.favoriteAnimeId ?? '' });
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const u = user!;

  const load = () => get<Customization>('/api/users/me/customization').then(setData).catch((e) => toast(errorText(e), 'error'));
  useEffect(() => {
    void load();
    get<{ animes: AnimeRow[] }>('/api/animes').then((r) => setAnimes(r.animes)).catch(() => {});
  }, []);

  const save = async (body: Record<string, unknown>, okText = 'Perfil actualizado') => {
    try {
      const r = await patch<{ user: Me }>('/api/users/me', body);
      setUser(r.user);
      toast(okText, 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  const upload = async (file: File, kind: 'avatar' | 'cover') => {
    if (file.size > 3 * 1024 * 1024) return toast('La imagen supera 3 MB', 'error');
    const fd = new FormData();
    fd.append('image', file);
    setUploading(true);
    try {
      const r = await api<{ url: string; user: Me }>(`/api/users/me/upload/${kind}`, { method: 'POST', body: fd });
      setUser(r.user);
      toast('Imagen subida', 'success');
      await load();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (!data) return <div className="grid place-items-center py-24"><Spinner /></div>;
  const of = (k: OwnedCosmetic['kind']) => data.cosmetics.filter((c) => c.kind === k);
  const lockNote = (c: OwnedCosmetic) => catalog?.byKey.get(c.key)?.unlock ?? c.description;

  return (
    <div>
      <PageTitle title="Personalizar perfil" subtitle="Los objetos bloqueados se consiguen jugando: nivel, racha, victorias, rango y logros." right={<Link to={`/perfil/${u.username}`} className="text-sm font-bold text-violet-300">Ver mi perfil →</Link>} />

      {/* live preview */}
      <div className="mb-6 overflow-hidden rounded-2xl border border-white/10">
        <div className="h-28" style={coverStyle(u.coverUrl, catalog)} />
        <div className="-mt-10 flex items-end gap-3 bg-gradient-to-t from-ink-850 to-transparent px-4 pb-3">
          <Avatar url={u.avatarUrl} frame={u.frame} size="lg" name={u.username} />
          <div className="pb-1">
            <div className="flex items-center gap-2"><span className="text-xl font-black">{u.username}</span><LevelChip level={u.level} /></div>
            <div className="flex items-center gap-2 text-sm">{u.title && <Pill color="#a78bfa">{u.title}</Pill>}<RankBadge rank={u.rank} compact /></div>
          </div>
        </div>
      </div>

      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[{ id: 'avatar', label: 'Avatar' }, { id: 'cover', label: 'Portada' }, { id: 'frame', label: 'Marco' }, { id: 'title', label: 'Título' }, { id: 'badges', label: 'Insignias' }, { id: 'info', label: 'Información' }]} />
      </div>

      {(tab === 'avatar' || tab === 'cover') && (
        <div className="space-y-4">
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Subir imagen propia</h2>
              <div>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], tab)} />
                <Button variant="ghost" loading={uploading} onClick={() => fileRef.current?.click()}>⬆ Subir {tab === 'avatar' ? 'avatar' : 'portada'}</Button>
              </div>
            </div>
            <p className="text-xs text-slate-500">JPG, PNG, WebP, GIF o AVIF de hasta 3 MB. Se recorta y convierte automáticamente ({tab === 'avatar' ? '256×256' : '1500×500'}) y se eliminan los metadatos. Sube solo imágenes propias o que tengas derecho a usar.</p>
            {data.uploads.filter((x) => x.kind === tab).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {data.uploads.filter((x) => x.kind === tab).map((x) => (
                  <ChoiceTile key={x.id} active={(tab === 'avatar' ? u.avatarUrl : u.coverUrl) === x.url} onClick={() => save(tab === 'avatar' ? { avatarUrl: x.url } : { coverUrl: x.url })} wide={tab === 'cover'}>
                    <img src={x.url} alt="Imagen subida" className="h-full w-full object-cover" />
                  </ChoiceTile>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-bold">{tab === 'avatar' ? 'Avatares de AnimeArena' : 'Portadas de AnimeArena'}</h2>
            <div className="flex flex-wrap gap-3">
              {of(tab).map((c) => {
                const value = tab === 'avatar' ? `/api/assets/avatars/${c.key}.svg` : `cosmetic:${c.key}`;
                const active = (tab === 'avatar' ? u.avatarUrl : u.coverUrl) === value;
                return (
                  <ChoiceTile key={c.key} active={active} locked={!c.owned} onClick={() => c.owned && save(tab === 'avatar' ? { avatarUrl: value } : { coverUrl: value })} wide={tab === 'cover'} title={c.owned ? c.name : `${c.name} · ${lockNote(c)}`}>
                    {tab === 'avatar' ? <img src={value} alt={c.name} className="h-full w-full" /> : <div className="h-full w-full" style={{ background: c.style?.bg }} />}
                  </ChoiceTile>
                );
              })}
            </div>
          </Card>
          <Card>
            <h2 className="mb-1 font-bold">Galería con licencia</h2>
            <p className="mb-3 text-xs text-slate-500">Imágenes aprobadas por el equipo con licencia o autorización de uso.</p>
            {data.gallery.filter((g) => g.kind === tab).length === 0 ? (
              <p className="text-sm text-slate-500">Todavía no hay imágenes autorizadas en la galería.</p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {data.gallery.filter((g) => g.kind === tab).map((g) => (
                  <div key={g.id} className="w-24">
                    <ChoiceTile active={(tab === 'avatar' ? u.avatarUrl : u.coverUrl) === g.url} onClick={() => save(tab === 'avatar' ? { avatarUrl: g.url } : { coverUrl: g.url })} wide={tab === 'cover'} title={g.name}>
                      <img src={g.url} alt={g.name} className="h-full w-full object-cover" />
                    </ChoiceTile>
                    <div className="mt-1 truncate text-[10px] text-slate-500" title={`${g.license} · ${g.attribution}`}>{g.license}{g.attribution && ` · ${g.attribution}`}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'frame' && (
        <Card>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {of('frame').map((c) => (
              <button key={c.key} disabled={!c.owned} onClick={() => save({ frame: c.key })} className={cx('flex flex-col items-center gap-2 rounded-xl border p-3', u.frame === c.key ? 'border-violet-500 bg-violet-500/10' : 'border-white/10', !c.owned && 'opacity-50')} title={c.owned ? c.name : lockNote(c)}>
                <Avatar url={u.avatarUrl} frame={c.key} size="lg" />
                <span className="text-sm font-bold">{c.name}</span>
                <span className="text-[11px] text-slate-500">{c.owned ? (u.frame === c.key ? 'Equipado' : 'Disponible') : `🔒 ${lockNote(c)}`}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {tab === 'title' && (
        <Card>
          <div className="grid gap-2 sm:grid-cols-3">
            {of('title').map((c) => (
              <button key={c.key} disabled={!c.owned} onClick={() => save({ titleKey: c.key })} className={cx('rounded-xl border p-3 text-left', u.titleKey === c.key ? 'border-violet-500 bg-violet-500/10' : 'border-white/10', !c.owned && 'opacity-50')}>
                <div className="font-black text-violet-300">{c.name}</div>
                <div className="text-xs text-slate-500">{c.owned ? (u.titleKey === c.key ? 'Equipado' : 'Disponible') : `🔒 ${lockNote(c)}`}</div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {tab === 'badges' && (
        <Card>
          <p className="mb-3 text-sm text-slate-400">Elige hasta 3 insignias para mostrar en tu perfil.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {of('badge').map((c) => {
              const on = u.badges.includes(c.key);
              return (
                <button
                  key={c.key}
                  disabled={!c.owned}
                  onClick={() => save({ badges: on ? u.badges.filter((b) => b !== c.key) : [...u.badges, c.key].slice(-3) })}
                  className={cx('flex items-center gap-3 rounded-xl border p-3 text-left', on ? 'border-violet-500 bg-violet-500/10' : 'border-white/10', !c.owned && 'opacity-50')}
                >
                  <span className="text-2xl">{c.style?.icon}</span>
                  <span>
                    <span className="block font-bold" style={{ color: c.style?.color }}>{c.name}</span>
                    <span className="block text-xs text-slate-500">{c.owned ? c.description : `🔒 ${lockNote(c)}`}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'info' && (
        <Card className="max-w-2xl space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">Biografía</span>
            <textarea value={info.bio} maxLength={280} onChange={(e) => setInfo({ ...info, bio: e.target.value })} rows={3} className="w-full rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 outline-none focus:border-violet-500" />
            <span className="text-xs text-slate-500">{info.bio.length}/280</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">Anime favorito</span>
            <select value={info.favoriteAnimeId} onChange={(e) => setInfo({ ...info, favoriteAnimeId: e.target.value })} className="w-full rounded-xl border border-white/10 bg-ink-900 px-3 py-2.5">
              <option value="">— Ninguno —</option>
              {animes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-400">Personaje favorito</span>
            <input value={info.favoriteCharacter} maxLength={60} onChange={(e) => setInfo({ ...info, favoriteCharacter: e.target.value })} className="w-full rounded-xl border border-white/10 bg-ink-900 px-3.5 py-2.5 outline-none focus:border-violet-500" />
          </label>
          <Button onClick={() => save({ bio: info.bio, favoriteCharacter: info.favoriteCharacter, favoriteAnimeId: info.favoriteAnimeId || null })}>Guardar</Button>
          <Alert kind="info">La partida rápida usa tu anime favorito entre los animes de la sala.</Alert>
        </Card>
      )}
    </div>
  );
}

function ChoiceTile({ active, locked, onClick, children, wide, title }: { active: boolean; locked?: boolean; onClick: () => void; children: React.ReactNode; wide?: boolean; title?: string }) {
  return (
    <button onClick={onClick} disabled={locked} title={title} aria-pressed={active} className={cx('relative overflow-hidden rounded-xl border-2 transition', wide ? 'h-16 w-40' : 'h-20 w-20', active ? 'border-violet-400 ring-2 ring-violet-400/40' : 'border-transparent hover:border-white/30', locked && 'cursor-not-allowed')}>
      {children}
      {locked && <span className="absolute inset-0 grid place-items-center bg-black/60 text-xl">🔒</span>}
    </button>
  );
}

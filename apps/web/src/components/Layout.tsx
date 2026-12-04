import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { cx } from '../lib/format';
import { Avatar, LevelChip, RankBadge, StreakFlame } from './identity';

const NAV = [
  { to: '/', label: 'Inicio', icon: '⛩️' },
  { to: '/jugar', label: 'Jugar', icon: '⚔️' },
  { to: '/rankings', label: 'Rankings', icon: '🏆' },
  { to: '/historial', label: 'Historial', icon: '📜' },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  const inGame = loc.pathname.startsWith('/sala/');

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-white/5 bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-black tracking-tight">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-violet-600 to-sakura-500 font-jp text-base">闘</span>
            <span>
              Anime<span className="text-gradient">Arena</span>
            </span>
          </Link>
          <nav className="ml-4 hidden gap-1 md:flex">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-sm font-semibold transition', isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white')}>
                {n.label}
              </NavLink>
            ))}
            {user?.role === 'admin' && (
              <NavLink to="/admin" className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-sm font-semibold', isActive ? 'bg-amber-500/20 text-amber-300' : 'text-amber-400/80 hover:text-amber-300')}>
                Admin
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {user ? (
              <>
                <span className="hidden sm:inline-flex">
                  <StreakFlame days={user.streak.current} size="sm" atRisk={user.streak.atRisk} />
                </span>
                <span className="hidden lg:inline-flex">
                  <RankBadge rank={user.rank} />
                </span>
                <div className="relative">
                  <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-full p-0.5 pr-2 hover:bg-white/5" aria-label="Menú de usuario" aria-expanded={menu}>
                    <Avatar url={user.avatarUrl} frame={user.frame} size="sm" name={user.username} />
                    <span className="hidden text-sm font-bold sm:inline">{user.username}</span>
                    <LevelChip level={user.level} />
                  </button>
                  {menu && (
                    <div className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-white/10 bg-ink-850 shadow-2xl" onMouseLeave={() => setMenu(false)}>
                      {[
                        ['Mi perfil', `/perfil/${user.username}`],
                        ['Personalizar perfil', '/perfil/editar'],
                        ['Amigos', '/amigos'],
                        ['Ajustes de cuenta', '/cuenta'],
                        ...(user.role === 'admin' ? [['Panel de administración', '/admin']] : []),
                      ].map(([l, to]) => (
                        <Link key={to} to={to} onClick={() => setMenu(false)} className="block px-4 py-2.5 text-sm hover:bg-white/5">
                          {l}
                        </Link>
                      ))}
                      <button
                        className="block w-full px-4 py-2.5 text-left text-sm text-rose-300 hover:bg-white/5"
                        onClick={async () => {
                          setMenu(false);
                          await logout();
                          nav('/');
                        }}
                      >
                        Cerrar sesión
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <Link to="/entrar" className="text-sm font-semibold text-slate-300 hover:text-white">
                  Entrar
                </Link>
                <Link to="/registro" className="rounded-xl bg-gradient-to-r from-violet-600 to-sakura-500 px-3.5 py-1.5 text-sm font-bold">
                  Crear cuenta
                </Link>
              </>
            )}
          </div>
        </div>
        {user && !user.emailVerified && !inGame && (
          <div className="border-t border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-200">
            Verifica tu email para proteger tu cuenta. <Link to="/cuenta" className="font-bold underline">Reenviar enlace</Link>
          </div>
        )}
      </header>

      <main className={cx('mx-auto w-full flex-1 px-4 py-6', inGame ? 'max-w-6xl pb-6' : 'max-w-6xl pb-24 md:pb-10')}>{children}</main>

      {!inGame && (
        <footer className="hidden border-t border-white/5 py-6 text-center text-xs text-slate-500 md:block">
          AnimeArena · Trivia de anime hecha por fans. Los nombres de obras y personajes pertenecen a sus respectivos autores; no se usan imágenes oficiales sin autorización.
        </footer>
      )}

      {/* mobile bottom navigation */}
      {!inGame && (
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-white/10 bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => cx('flex flex-col items-center py-2 text-[11px] font-semibold', isActive ? 'text-white' : 'text-slate-500')}>
              <span className="text-lg">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

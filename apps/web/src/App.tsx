import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { HomePage } from './pages/Home';
import { LoginPage, RegisterPage, ForgotPage, ResetPage, VerifyPage } from './pages/Auth';

const PlayPage = lazy(() => import('./pages/Play').then((m) => ({ default: m.PlayPage })));
const RoomPage = lazy(() => import('./game/RoomPage').then((m) => ({ default: m.RoomPage })));
const ProfilePage = lazy(() => import('./pages/Profile').then((m) => ({ default: m.ProfilePage })));
const EditProfilePage = lazy(() => import('./pages/EditProfile').then((m) => ({ default: m.EditProfilePage })));
const RankingsPage = lazy(() => import('./pages/Rankings').then((m) => ({ default: m.RankingsPage })));
const HistoryPage = lazy(() => import('./pages/History').then((m) => ({ default: m.HistoryPage })));
const MatchDetailPage = lazy(() => import('./pages/History').then((m) => ({ default: m.MatchDetailPage })));
const FriendsPage = lazy(() => import('./pages/Friends').then((m) => ({ default: m.FriendsPage })));
const AccountPage = lazy(() => import('./pages/Account').then((m) => ({ default: m.AccountPage })));
const AdminPage = lazy(() => import('./pages/admin/Admin').then((m) => ({ default: m.AdminPage })));

function Loading() {
  return (
    <div className="grid place-items-center py-24">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`/entrar?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Layout>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/entrar" element={<LoginPage />} />
          <Route path="/registro" element={<RegisterPage />} />
          <Route path="/recuperar" element={<ForgotPage />} />
          <Route path="/restablecer" element={<ResetPage />} />
          <Route path="/verificar" element={<VerifyPage />} />
          <Route path="/jugar" element={<RequireAuth><PlayPage /></RequireAuth>} />
          <Route path="/sala/:code" element={<RequireAuth><RoomPage /></RequireAuth>} />
          <Route path="/perfil/editar" element={<RequireAuth><EditProfilePage /></RequireAuth>} />
          <Route path="/perfil/:username" element={<ProfilePage />} />
          <Route path="/rankings" element={<RankingsPage />} />
          <Route path="/historial" element={<RequireAuth><HistoryPage /></RequireAuth>} />
          <Route path="/historial/:id" element={<RequireAuth><MatchDetailPage /></RequireAuth>} />
          <Route path="/amigos" element={<RequireAuth><FriendsPage /></RequireAuth>} />
          <Route path="/cuenta" element={<RequireAuth><AccountPage /></RequireAuth>} />
          <Route path="/admin/*" element={<RequireAuth admin><AdminPage /></RequireAuth>} />
          <Route path="*" element={<div className="py-24 text-center text-slate-400">Página no encontrada</div>} />
        </Routes>
      </Suspense>
    </Layout>
  );
}

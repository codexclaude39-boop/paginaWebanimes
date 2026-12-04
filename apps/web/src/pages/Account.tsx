import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Field, PageTitle, useToast } from '../components/ui';
import { errorText, patch, post } from '../lib/api';
import { useAuth, type Me } from '../lib/auth';
import { resetSocket } from '../lib/socket';
import { dateTime } from '../lib/format';

export function AccountPage() {
  const { user, setUser, refresh } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const u = user!;
  const [pw, setPw] = useState({ current: '', password: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [tz, setTz] = useState(u.timezone);
  const zones = useMemo(() => {
    try {
      return (Intl as any).supportedValuesOf('timeZone') as string[];
    } catch {
      return [u.timezone];
    }
  }, [u.timezone]);
  const nextTzChange = u.timezoneChangedAt ? new Date(new Date(u.timezoneChangedAt).getTime() + 30 * 86_400_000) : null;
  const tzLocked = !!nextTzChange && nextTzChange > new Date();

  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    setPwBusy(true);
    try {
      await post('/api/auth/change-password', pw);
      toast('Contraseña cambiada. Se han cerrado tus otras sesiones.', 'success');
      setPw({ current: '', password: '' });
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4">
      <PageTitle title="Ajustes de cuenta" />
      <Card className="space-y-3">
        <h2 className="font-bold">Email</h2>
        <p className="text-sm text-slate-300">{u.email} {u.emailVerified ? <span className="text-emerald-400">· verificado</span> : <span className="text-amber-300">· sin verificar</span>}</p>
        {!u.emailVerified && (
          <Button variant="ghost" onClick={() => post('/api/auth/resend-verification').then(() => toast('Enlace enviado. Revisa tu correo.', 'success')).catch((e) => toast(errorText(e), 'error'))}>
            Reenviar enlace de verificación
          </Button>
        )}
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Zona horaria</h2>
        <p className="text-sm text-slate-400">Define cuándo empieza tu día para la racha diaria. Para evitar manipulaciones solo puede cambiarse una vez cada 30 días.</p>
        <div className="flex gap-2">
          <select value={tz} disabled={tzLocked} onChange={(e) => setTz(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-ink-900 px-3 py-2.5" aria-label="Zona horaria">
            {zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
          <Button
            disabled={tzLocked || tz === u.timezone}
            onClick={() => patch<{ user: Me }>('/api/users/me', { timezone: tz }).then((r) => { setUser(r.user); toast('Zona horaria actualizada', 'success'); }).catch((e) => toast(errorText(e), 'error'))}
          >
            Guardar
          </Button>
        </div>
        {tzLocked && <Alert kind="info">Podrás volver a cambiarla a partir del {dateTime(nextTzChange!)}.</Alert>}
      </Card>
      <Card>
        <h2 className="mb-3 font-bold">Cambiar contraseña</h2>
        <form onSubmit={changePw} className="space-y-3">
          <Field label="Contraseña actual" type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <Field label="Contraseña nueva" type="password" autoComplete="new-password" required value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} hint="Mínimo 8 caracteres, con letras y números" />
          <Button type="submit" loading={pwBusy}>Cambiar contraseña</Button>
        </form>
      </Card>
      <Card className="space-y-2">
        <h2 className="font-bold">Sesiones</h2>
        <p className="text-sm text-slate-400">Cierra la sesión en todos tus dispositivos (por ejemplo si usaste un ordenador compartido).</p>
        <Button
          variant="danger"
          onClick={async () => {
            await post('/api/auth/logout-all').catch(() => {});
            resetSocket();
            await refresh();
            nav('/entrar');
          }}
        >
          Cerrar todas las sesiones
        </Button>
      </Card>
    </div>
  );
}

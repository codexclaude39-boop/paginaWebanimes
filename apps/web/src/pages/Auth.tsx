import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Field } from '../components/ui';
import { errorText, post } from '../lib/api';
import { useAuth } from '../lib/auth';

function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-6">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-violet-600 to-sakura-500 font-jp text-2xl shadow-glow">闘</div>
        <h1 className="font-display text-3xl font-black">{title}</h1>
        {subtitle && <p className="mt-1 text-slate-400">{subtitle}</p>}
      </div>
      <Card>{children}</Card>
    </div>
  );
}

const safeNext = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/');

export function LoginPage() {
  const { login, user } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [form, setForm] = useState({ login: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = safeNext(params.get('next'));

  useEffect(() => {
    if (user) nav(next, { replace: true });
  }, [user, nav, next]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.login.trim(), form.password);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Bienvenido de vuelta" subtitle="Tu racha te está esperando">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Email o usuario" autoComplete="username" required value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
        <Field label="Contraseña" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <Button type="submit" loading={busy} className="w-full">
          Entrar
        </Button>
        <div className="flex justify-between text-sm">
          <Link to="/recuperar" className="text-slate-400 hover:text-white">
            ¿Olvidaste tu contraseña?
          </Link>
          <Link to={`/registro${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-violet-300 hover:text-violet-200">
            Crear cuenta
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { register, user } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', username: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = safeNext(params.get('next'));
  const submitted = useRef(false);

  useEffect(() => {
    if (user && !submitted.current) nav(next, { replace: true });
  }, [user, nav, next]);

  const pwOk = form.password.length >= 8 && /[a-zA-Z]/.test(form.password) && /\d/.test(form.password);
  const userOk = /^[a-zA-Z0-9_]{3,20}$/.test(form.username);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirm) return setError('Las contraseñas no coinciden');
    setBusy(true);
    setError('');
    try {
      submitted.current = true;
      await register(form.email.trim(), form.username.trim(), form.password);
      nav(next === '/' ? '/jugar' : next, { replace: true });
    } catch (err) {
      submitted.current = false;
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Crea tu cuenta" subtitle="Compite, sube de rango y mantén tu racha">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <Field
          label="Nombre de usuario"
          autoComplete="username"
          required
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          hint="3–20 caracteres: letras, números y _"
          error={form.username && !userOk ? 'Solo letras, números y _ (3–20)' : undefined}
        />
        <Field
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          required
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          hint="Mínimo 8 caracteres, con letras y números"
          error={form.password && !pwOk ? 'Mínimo 8 caracteres, con letras y números' : undefined}
        />
        <Field label="Repite la contraseña" type="password" autoComplete="new-password" required value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} error={form.confirm && form.confirm !== form.password ? 'No coincide' : undefined} />
        <Button type="submit" loading={busy} disabled={!pwOk || !userOk} className="w-full">
          Crear cuenta
        </Button>
        <p className="text-center text-xs text-slate-500">Te enviaremos un enlace para verificar tu email. Tu zona horaria se detecta automáticamente para calcular tu racha diaria.</p>
        <p className="text-center text-sm">
          ¿Ya tienes cuenta?{' '}
          <Link to="/entrar" className="font-semibold text-violet-300">
            Entra
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/api/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell title="Recuperar contraseña">
      {sent ? (
        <Alert kind="success">Si existe una cuenta con ese email, recibirás un enlace para elegir una contraseña nueva. Caduca en 1 hora.</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Email de tu cuenta" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} className="w-full">
            Enviar enlace
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/api/auth/reset-password', { token, password: pw });
      setDone(true);
      setTimeout(() => nav('/entrar'), 1800);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  if (!token) return <AuthShell title="Enlace no válido"><Alert>Falta el token. Solicita un nuevo enlace.</Alert></AuthShell>;
  return (
    <AuthShell title="Nueva contraseña">
      {done ? (
        <Alert kind="success">Contraseña actualizada. Por seguridad hemos cerrado todas tus sesiones. Redirigiendo…</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Contraseña nueva" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} hint="Mínimo 8 caracteres, con letras y números" />
          <Button type="submit" loading={busy} className="w-full">
            Guardar
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyPage() {
  const [params] = useSearchParams();
  const { refresh } = useAuth();
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');
  const [error, setError] = useState('');
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const token = params.get('token');
    if (!token) {
      setState('error');
      setError('Falta el token de verificación');
      return;
    }
    post('/api/auth/verify-email', { token })
      .then(async () => {
        setState('ok');
        await refresh();
      })
      .catch((e) => {
        setState('error');
        setError(errorText(e));
      });
  }, [params, refresh]);
  return (
    <AuthShell title="Verificación de email">
      {state === 'working' && <p className="text-center text-slate-400">Verificando…</p>}
      {state === 'ok' && (
        <div className="space-y-4 text-center">
          <Alert kind="success">¡Email verificado! Tu cuenta está protegida.</Alert>
          <Link to="/jugar" className="inline-block font-bold text-violet-300">
            Ir a jugar →
          </Link>
        </div>
      )}
      {state === 'error' && <Alert>{error}. Puedes pedir otro enlace desde Ajustes de cuenta.</Alert>}
    </AuthShell>
  );
}

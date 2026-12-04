// Sign-in, registration (when an administrator has opened it), "forgot password" and the page a
// reset link opens. Shown instead of the application while nobody is signed in.
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../hooks/useAuth.js';
import AuthTrafficIllustration from '../components/AuthTrafficIllustration.jsx';

const MIN_PASSWORD = 10;

/** Share the sign-in layout across registration and password-recovery screens. */
function AuthShell({ title, lead, children, footer }) {
  return (
    <div className="auth-page">
      <aside className="auth-intro" aria-label="About VANET Traffic">
        <div className="auth-brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span> VANET Traffic</div>
        <div className="auth-intro-copy">
          <h2>Intelligent networks.<br />Smarter cities.</h2>
          <p>Connected infrastructure, adaptive traffic signals and intelligent urban mobility.</p>
        </div>
        <AuthTrafficIllustration />
        <div className="auth-intro-footer"><span>Connected infrastructure</span><span>Adaptive signals</span><span>Traffic analytics</span></div>
      </aside>
      <div className="auth-form-area">
      <section className="card auth-card" aria-labelledby="auth-h">
        <h1 id="auth-h">{title}</h1>
        {lead && <p className="muted" style={{ margin: 0 }}>{lead}</p>}
        {children}
        {footer && <div className="auth-links small">{footer}</div>}
      </section>
      <p className="muted small auth-note">
        Intelligent traffic signal control over vehicular networks
      </p>
      </div>
    </div>
  );
}

/** Pair each authentication input with its label, validation message and help text. */
function Field({ label, hint, error, ...input }) {
  const id = `f-${input.name}`;
  return (
    <label className="field" htmlFor={id}>{label}
      <input id={id} aria-invalid={error ? 'true' : undefined} aria-describedby={hint || error ? `${id}-h` : undefined} {...input} />
      {(error || hint) && <span id={`${id}-h`} className={`small ${error ? 'bad' : 'muted'}`}>{error || hint}</span>}
    </label>
  );
}

/** Field messages from the gateway's validation ({issues: [{path, message}]}). */
const fieldErrors = (err) => Object.fromEntries((err.body?.issues || []).map((i) => [i.path, i.message]));

/** Keep submission progress and gateway validation errors consistent across authentication forms. */
function useSubmit(action) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState({});
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await action();
    } catch (err) {
      setFields(fieldErrors(err));
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, fields, submit };
}

/** Sign in for the browser or the current tab using the existing session flow. */
export function Login() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // In a tab that asked for another account, the sign-in is for this tab only
  const [tabOnly, setTabOnly] = useState(auth.tabLogin);
  const { busy, error, fields, submit } = useSubmit(() => auth.login(email, password, { tab: tabOnly }));
  return (
    <AuthShell title={auth.tabLogin ? 'Sign in to this tab' : 'Welcome back'}
      lead={auth.tabLogin ? 'Use another account here. Your other tabs keep the account they are signed in with.'
        : 'Sign in to your traffic management workspace.'}
      footer={(
        <>
          <Link to="/forgot-password">Forgot your password?</Link>
          {auth.registration && <Link to="/register">Create an account</Link>}
        </>
      )}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Email or username" name="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
          required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)} error={fields.password} />
        <label className="check-row">
          <input type="checkbox" checked={tabOnly} onChange={(e) => setTabOnly(e.target.checked)} />
          <span>Only in this tab <span className="small muted">(other tabs can stay signed in with another account)</span></span>
        </label>
        {error && <div className="notice error" role="alert">{error}</div>}
        <button type="submit" className="btn primary" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {auth.tabLogin && (
          <button type="button" className="btn" onClick={auth.cancelTabLogin}>Cancel: back to the account of the other tabs</button>
        )}
      </form>
    </AuthShell>
  );
}

/** Create a viewer account only when registration is enabled by an administrator. */
export function Register() {
  const auth = useAuth();
  const [form, setForm] = useState({ name: '', email: '', password: '', again: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const mismatch = form.again && form.password !== form.again;
  const { busy, error, fields, submit } = useSubmit(() => auth.register(form.email, form.name, form.password));
  if (!auth.registration) return <Navigate to="/login" replace />;
  return (
    <AuthShell title="Create an account" lead="New accounts can watch the live simulation and the results."
      footer={<Link to="/login">Already have an account? Sign in</Link>}>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Name" name="name" autoComplete="name" required value={form.name} onChange={set('name')} error={fields.name} />
        <Field label="Email" name="email" type="email" autoComplete="username" required value={form.email} onChange={set('email')} error={fields.email} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD}
          value={form.password} onChange={set('password')} error={fields.password} hint={`At least ${MIN_PASSWORD} characters`} />
        <Field label="Repeat password" name="again" type="password" autoComplete="new-password" required value={form.again}
          onChange={set('again')} error={mismatch ? 'The passwords are not the same' : null} />
        {error && <div className="notice error" role="alert">{error}</div>}
        <button type="submit" className="btn primary"
          disabled={busy || !form.name || !form.email || form.password.length < MIN_PASSWORD || form.password !== form.again}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
    </AuthShell>
  );
}

/** Request a reset link without exposing whether an account exists. */
export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(null);
  const { busy, error, fields, submit } = useSubmit(async () => setSent((await api.forgotPassword(email)).message));
  return (
    <AuthShell title="Forgot your password?"
      lead="Enter your email. An administrator will be notified and will send you a link to choose a new password."
      footer={<Link to="/login">Back to sign in</Link>}>
      {sent ? <div className="notice" role="status">{sent}</div> : (
        <form className="stack" onSubmit={submit} noValidate>
          <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus value={email}
            onChange={(e) => setEmail(e.target.value)} error={fields.email} />
          {error && <div className="notice error" role="alert">{error}</div>}
          <button type="submit" className="btn primary" disabled={busy || !email}>{busy ? 'Sending…' : 'Ask for a reset link'}</button>
        </form>
      )}
    </AuthShell>
  );
}

/** Validate the repeated password and submit it with the reset token from the URL. */
export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState(false);
  const mismatch = again && password !== again;
  const { busy, error, fields, submit } = useSubmit(async () => {
    await api.resetPassword(token, password);
    setDone(true);
  });
  if (!token) {
    return (
      <AuthShell title="Reset link missing" footer={<Link to="/login">Back to sign in</Link>}>
        <div className="notice error" role="alert">This page needs the reset link an administrator sent you.</div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" footer={<Link to="/login">Back to sign in</Link>}>
      {done ? (
        <>
          <div className="notice" role="status">Your password was changed. Sign in with the new password.</div>
          <button type="button" className="btn primary" onClick={() => navigate('/login', { replace: true })}>Go to sign in</button>
        </>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          <Field label="New password" name="password" type="password" autoComplete="new-password" required autoFocus
            minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)}
            error={fields.password} hint={`At least ${MIN_PASSWORD} characters`} />
          <Field label="Repeat password" name="again" type="password" autoComplete="new-password" required value={again}
            onChange={(e) => setAgain(e.target.value)} error={mismatch ? 'The passwords are not the same' : null} />
          {error && <div className="notice error" role="alert">{error}</div>}
          <button type="submit" className="btn primary" disabled={busy || password.length < MIN_PASSWORD || password !== again}>
            {busy ? 'Saving…' : 'Set new password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

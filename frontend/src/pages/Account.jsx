import { useRef, useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { post } from '../services/api.js';
import { Button, Feedback, Field } from '../components/UI.jsx';

export default function Account({ register = false }) {
  const { login, notice } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    const bytes = new TextEncoder().encode(body.password).length;
    if (register && (!body.name.trim() || bytes < 12 || bytes > 256)) {
      setError(new Error('Enter your name and a password of 12 to 256 bytes.'));
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (register) {
        await post('/auth/register', body);
        navigate('/login', { state: { registered: true, next: state?.next }, replace: true });
      } else {
        await login(body);
        const next = state?.next;
        navigate(typeof next === 'string' && /^\/(?!\/)/.test(next) ? next : '/bookings', { replace: true });
      }
    } catch (error) {
      setError(error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <section className="wrap account-wrap">
    <div className="card account">
      <span className="tile-icon"><ShieldCheck size={24} /></span>
      <h1>{register ? 'Create an account' : 'Sign in'}</h1>
      <p>{register ? 'Create an account to reserve berths and manage your journeys.' : 'Access your bookings and saved reservation details.'}</p>
      {!register && state?.registered && <div className="feedback success" role="status">Account created. Sign in to continue.</div>}
      {!register && !state?.registered && notice && <div className="feedback" role="status">{notice}</div>}
      <Feedback error={error} />
      <form onSubmit={submit} key={String(register)} className="stack">
        {register && <Field label="Full name">{props => <input {...props} required name="name" autoComplete="name" maxLength="100" />}</Field>}
        <Field label="Email">{props => <input {...props} required type="email" name="email" maxLength="150" autoComplete="email" />}</Field>
        <Field label="Password" hint={register ? 'Use at least 12 characters for an ASCII password.' : undefined}>{props => <input {...props} required type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} />}</Field>
        <Button disabled={busy} type="submit">{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></Button>
      </form>
      <p>{register ? 'Already registered? ' : 'New to RailwayX? '}
        <Link state={{ next: state?.next }} to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </div>
  </section>;
}

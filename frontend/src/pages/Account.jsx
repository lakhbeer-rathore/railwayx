import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Check, Circle, ShieldCheck } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { patch, post } from '../services/api.js';
import { Button, Feedback, Field } from '../components/UI.jsx';
import { newPasswordError, passwordRequirements } from '../../../src/auth/password-policy.mjs';

const titles = {
  login: 'Sign in', register: 'Create an account', verify: 'Verify your email',
  forgot: 'Recover your account', reset: 'Choose a new password',
};

function PasswordFields({ create }) {
  const [visible,setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const requirementsId = useId();
  return <>
    <Field label="Password">
      {props => <input {...props} required type={visible ? 'text' : 'password'} name="password"
        aria-describedby={create ? requirementsId : undefined}
        onChange={create ? event => setPassword(event.target.value) : undefined}
        autoComplete={create ? 'new-password' : 'current-password'} />}
    </Field>
    {create && <ul id={requirementsId} className="password-requirements" aria-label="Password requirements">
      {passwordRequirements.map(({ label, test }) => {
        const met = test(password);
        const Icon = met ? Check : Circle;
        return <li key={label} className={met ? 'met' : undefined}>
          <Icon size={16} aria-hidden="true" />
          <span><span className="password-requirement-state">{met ? 'Met: ' : 'Required: '}</span>{label}</span>
        </li>;
      })}
    </ul>}
    {create && <Field label="Confirm password">{props => <input {...props} required
      type={visible ? 'text' : 'password'} name="confirmPassword" autoComplete="new-password" />}</Field>}
    <label className="check"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} /> Show password</label>
  </>;
}

function validateNewPassword(body) {
  const error = newPasswordError(body.password, body.confirmPassword);
  if (error) throw new Error(error);
}

function PersonalFields({ user }) {
  return <>
    <Field label="Full name">{props => <input {...props} required name="name" autoComplete="name" maxLength={100} defaultValue={user?.name} />}</Field>
    <Field label="Mobile number (optional)">{props => <input {...props} type="tel" name="phone" autoComplete="tel"
      maxLength={16} pattern="[+]?[0-9]{7,15}" defaultValue={user?.phone || ''} />}</Field>
  </>;
}

export default function Account({ mode = 'login' }) {
  const { state, key } = useLocation();
  return <AccountForm key={key + mode} mode={mode} state={state} />;
}

function AccountForm({ mode, state }) {
  const { login, notice } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(state?.challenge);
  const [sendAgainAt, setSendAgainAt] = useState(Date.now() + (state?.challenge?.resendAfter || 0) * 1000);
  const [now, setNow] = useState(Date.now);
  const [sent, setSent] = useState(false);
  const inFlight = useRef(false);
  const signingIn = mode === 'login';
  const registering = mode === 'register';
  const verifying = mode === 'verify';
  const forgot = mode === 'forgot';
  const resetting = mode === 'reset';
  const delay = Math.max(0, Math.ceil((sendAgainAt - now) / 1000));

  useEffect(() => {
    if (!verifying) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [verifying]);

  async function perform(work) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try { await work(); }
    catch (failure) { setError(failure); }
    finally { setBusy(false); inFlight.current = false; }
  }

  function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    void perform(async () => {
      const next = state?.next;
      if (registering || resetting) validateNewPassword(body);
      if (signingIn) {
        const data = await login(body);
        if (data.verificationRequired) navigate('/verify', { state: { next,challenge:data } });
        else navigate(typeof next === 'string' && /^\/(?!\/)/.test(next) ? next : '/bookings', { replace:true });
      } else if (registering || forgot) {
        const { data } = await post(registering ? '/auth/register' : '/auth/forgot',body);
        navigate('/verify', { state:{ next,challenge:data,recovery:forgot } });
      } else if (verifying) {
        const { data } = await post('/auth/verify', { challengeId:challenge.challengeId,otp:body.otp });
        if (data.resetToken) navigate('/reset-password', { replace:true,state:{ next,resetToken:data.resetToken } });
        else navigate('/login', { replace:true,state:{ next,completed:'Email verified. Sign in to continue.' } });
      } else if (resetting) {
        await post('/auth/reset', { ...body,resetToken:state.resetToken });
        navigate('/login', { replace:true,state:{ next,completed:'Password changed. Sign in with your new password.' } });
      }
    });
  }

  function resend() {
    void perform(async () => {
      const { data } = await post('/auth/resend', { challengeId:challenge.challengeId });
      setChallenge(data);
      setNow(Date.now());
      setSendAgainAt(Date.now() + data.resendAfter * 1000);
      setSent(true);
    });
  }

  const missing = (verifying && !challenge) || (resetting && !state?.resetToken);
  return <section className="wrap account-wrap">
    <div className="card account">
      <span className="tile-icon"><ShieldCheck size={24} /></span>
      <h1>{titles[mode]}</h1>
      {signingIn && (state?.completed || notice) && <div className="feedback success" role="status">{state?.completed || notice}</div>}
      {verifying && !missing && <p>{state?.recovery ? 'If the account can be recovered, we sent a code.' : 'Enter the six-digit code sent to your email.'} Codes expire after five minutes.</p>}
      {sent && <div className="feedback success" role="status">A new code was requested.</div>}
      <Feedback error={error} />
      {missing ? <p>This request needs a code first. <Link to="/forgot-password">Request a recovery code</Link> or <Link to="/register">register</Link>.</p>
        : <form onSubmit={submit} className="stack">
          {registering && <PersonalFields />}
          {(signingIn || registering || forgot) && <Field label="Email">{props => <input {...props} required
            type="email" name="email" maxLength={150} autoComplete="email" />}</Field>}
          {(signingIn || registering || resetting) && <PasswordFields create={!signingIn} />}
          {verifying && <Field label="Verification code">{props => <input {...props} required name="otp" type="text"
            inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" />}</Field>}
          <Button disabled={busy} type="submit">{busy ? 'Please wait…' : verifying ? 'Verify code' : forgot ? 'Send reset code' : resetting ? 'Change password' : titles[mode]} <ArrowRight size={17} /></Button>
          {verifying && <Button variant="outline" type="button" onClick={resend} disabled={busy || delay > 0}>{delay ? `Resend in ${delay}s` : 'Resend code'}</Button>}
        </form>}
      {signingIn && <p><Link to="/forgot-password">Forgot your password?</Link></p>}
      <p><Link state={{ next:state?.next }} to={signingIn ? '/register' : '/login'}>{signingIn ? 'Create an account' : 'Back to sign in'}</Link></p>
    </div>
  </section>;
}

export function Profile() {
  const { session,logout,updateUser,forgetSession } = useAuth();
  const navigate = useNavigate();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(null);
  const [saved,setSaved] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const { data } = await patch('/auth/me',{ token:session.token },body);
      updateUser(data);
      setSaved(true);
    } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  async function signOutAll() {
    setBusy(true);
    setError(null);
    try { await logout(true,session.token); navigate('/'); }
    catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  async function changePassword(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    try {
      validateNewPassword(body);
      await post('/auth/password',body,{ token:session.token });
      forgetSession();
      navigate('/login',{ replace:true,state:{ completed:'Password changed. Sign in again.' } });
    } catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  return <section className="wrap account-wrap"><div className="card account">
    <h1>My profile</h1><p>{session.user.email} · Verified</p>
    <Feedback error={error} />
    {saved && <div className="feedback success" role="status">Profile saved.</div>}
    <form className="stack" onSubmit={submit}><PersonalFields user={session.user} />
      <Button disabled={busy} type="submit">Save profile</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={signOutAll}>Sign out all devices</Button>
    </form>
    <form className="stack" onSubmit={changePassword}>
      <h2>Change password</h2>
      <Field label="Current password">{props => <input {...props} required type="password" name="currentPassword" autoComplete="current-password" />}</Field>
      <PasswordFields create />
      <Button disabled={busy} type="submit">Change password</Button>
    </form>
  </div></section>;
}

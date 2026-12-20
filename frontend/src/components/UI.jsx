import { useId } from 'react';
import { AlertCircle, LoaderCircle, TicketX } from 'lucide-react';
import { statusLabel } from '../services/reservations.js';

export function Field({ label, hint, children }) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {children({ id, 'aria-describedby': hint ? id + '-hint' : undefined })}
    {hint && <small id={id + '-hint'}>{hint}</small>}
  </div>;
}

export function Button({ children, variant = 'primary', ...props }) {
  return <button className={`button ${variant}`} type="button" {...props}>{children}</button>;
}

export function Feedback({ error, loading, empty, onRetry }) {
  if (error) return <div className="feedback error" role="alert">
    <AlertCircle size={19} /><span>{error.message || error}</span>
    {onRetry && <Button variant="quiet" onClick={onRetry}>Retry</Button>}
  </div>;
  if (loading) return <div className="feedback" role="status"><LoaderCircle className="spin" size={19} /> Loading…</div>;
  if (empty) return <div className="feedback empty"><TicketX size={22} /> {empty}</div>;
  return null;
}

export function Status({ value }) {
  return <span className={`status status-${value?.toLowerCase() || 'unknown'}`}><span />{statusLabel(value)}</span>;
}

export function PageHeading({ title, description, children }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}

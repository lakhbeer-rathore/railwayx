import { useEffect, useState } from 'react';
import { ArrowLeftRight, CalendarDays, MapPin, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { listStations } from '../services/api.js';
import { Button, Feedback, Field } from './UI.jsx';

export function StationField({ label, stations, value, onChange, disabled }) {
  return <Field label={label}>{props => <div className="input-icon">
    <MapPin size={18} />
    <select {...props} required disabled={disabled} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Choose a station</option>
      {stations.map(station => <option key={station.code} value={station.code}>{station.name} ({station.code})</option>)}
    </select>
  </div>}</Field>;
}

export default function SearchForm({ initial = {}, compact = false }) {
  const navigate = useNavigate();
  const [from, setFrom] = useState(initial.from || '');
  const [to, setTo] = useState(initial.to || '');
  const [date, setDate] = useState(initial.date || '');
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    listStations(controller.signal).then(setStations).catch(error => {
      if (!controller.signal.aborted) setCatalogError(error);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  function search(event) {
    event.preventDefault();
    if (from === to) return setError('Choose two different stations.');
    setError('');
    navigate('/trains?' + new URLSearchParams({ from, to, date }));
  }

  return <form className={`search-card card ${compact ? 'compact' : ''}`} onSubmit={search}>
    {!compact && <h2>Find your train</h2>}
    <div className="search-fields">
      <StationField label="From" stations={stations} value={from} disabled={loading} onChange={setFrom} />
      <button type="button" className="swap" aria-label="Swap stations" onClick={() => { setFrom(to); setTo(from); }}><ArrowLeftRight size={19} /></button>
      <StationField label="To" stations={stations} value={to} disabled={loading} onChange={setTo} />
      <Field label="Journey date">{props => <div className="input-icon"><CalendarDays size={18} />
        <input {...props} required type="date" value={date} onChange={event => setDate(event.target.value)} />
      </div>}</Field>
      <Button type="submit" disabled={loading || !stations.length}><Search size={18} /> Search trains</Button>
    </div>
    <p className="help">Use the train’s scheduled departure date from its first station.</p>
    <Feedback error={catalogError || error} loading={loading} empty={!loading && !stations.length ? 'No stations found. Load the synthetic development fixture.' : null}
      onRetry={catalogError ? () => { setCatalogError(null); setLoading(true); setRevision(revision + 1); } : undefined} />
  </form>;
}

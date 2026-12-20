import { useEffect, useId, useState } from 'react';
import { ArrowLeftRight, CalendarDays, MapPin, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useResource } from './useResource.js';
import { Button, Feedback, Field } from './UI.jsx';

function StationField({ label, value, onChange }) {
  const listId = useId();
  const [query, setQuery] = useState(value?.name ? `${value.name} (${value.code})` : value?.code || '');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (value) setQuery(value.name ? `${value.name} (${value.code})` : value.code);
  }, [value]);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => { setTerm(query.trim()); setActive(0); }, 180);
    return () => clearTimeout(timer);
  }, [open, query]);
  const results = useResource(open ? '/stations?' + new URLSearchParams({ q: term, limit: 12 }) : null);
  const options = results.data?.data ?? [];
  function choose(station) {
    onChange(station);
    setOpen(false);
  }
  function keys(event) {
    if (event.key === 'Escape') { setOpen(false); return; }
    if (!open || !options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => (index + options.length + (event.key === 'ArrowDown' ? 1 : -1)) % options.length);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(options[active] || options[0]);
    }
  }
  return <Field label={label}>{props => <div className="input-icon station-combobox">
    <MapPin size={18} />
    <input {...props} required maxLength="80" role="combobox" aria-autocomplete="list"
      aria-expanded={open} aria-controls={listId} autoComplete="off"
      aria-activedescendant={open && options[active] ? listId + '-' + active : undefined}
      placeholder="Station name or code" value={query} onKeyDown={keys} onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)} onChange={event => {
        setQuery(event.target.value); onChange(null); setOpen(true);
      }} />
    {open && <div className="station-options">
      <Feedback {...results} empty={results.data && options.length === 0 ? 'No matching stations.' : null} />
      <ul id={listId} role="listbox" aria-label={label + ' stations'}>
        {options.map((station, index) => <li key={station.id} role="option" id={listId + '-' + index}
          aria-selected={index === active} onMouseDown={event => event.preventDefault()} onClick={() => choose(station)}>
          <strong>{station.code}</strong> {station.name}
        </li>)}
      </ul>
    </div>}
  </div>}</Field>;
}

export default function SearchForm({ initial = {}, compact = false }) {
  const navigate = useNavigate();
  const [from, setFrom] = useState(initial.from ? { code: initial.from } : null);
  const [to, setTo] = useState(initial.to ? { code: initial.to } : null);
  const [date, setDate] = useState(initial.date || '');
  const [coachClass, setClass] = useState(initial.class || '');
  const [error, setError] = useState('');

  function search(event) {
    event.preventDefault();
    if (!from || !to) return setError('Choose a station from each list.');
    if (from.code === to.code) return setError('Choose two different stations.');
    setError('');
    navigate('/trains?' + new URLSearchParams({ from: from.code, to: to.code, date, ...(coachClass ? { class:coachClass } : {}) }));
  }

  return <form className={`search-card card ${compact ? 'compact' : ''}`} onSubmit={search}>
    {!compact && <h2>Find your train</h2>}
    <div className="search-fields">
      <StationField label="From" value={from} onChange={setFrom} />
      <button type="button" className="swap" aria-label="Swap stations" disabled={!from || !to}
        onClick={() => { setFrom(to); setTo(from); }}><ArrowLeftRight size={19} /></button>
      <StationField label="To" value={to} onChange={setTo} />
      <Field label="Journey date">{props => <div className="input-icon"><CalendarDays size={18} />
        <input {...props} required type="date" value={date} onChange={event => setDate(event.target.value)} />
      </div>}</Field>
      <Button type="submit"><Search size={18} /> Search trains</Button>
    </div>
    <div className="search-class"><Field label="Travel class">{props => <select {...props} value={coachClass} onChange={event => setClass(event.target.value)}>
      <option value="">All classes</option><option value="SL">Sleeper</option><option value="3A">3AC</option><option value="2A">2AC</option>
    </select>}</Field></div>
    <p className="help">Enter the date you board. Overnight services may leave their origin a day earlier.</p>
    <Feedback error={error} />
  </form>;
}

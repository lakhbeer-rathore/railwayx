import { useRef, useState } from 'react';
import { Armchair, ArrowRight, Clock3, ShieldCheck } from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Feedback, Field, PageHeading } from '../components/UI.jsx';
import { useResource } from '../components/useResource.js';
import { useAuth } from '../context/AuthContext.jsx';
import { post } from '../services/api.js';
import AutomaticBooking from '../components/AutomaticBooking.jsx';
import { fare, isId, passengerPayload } from '../services/reservations.js';

function SegmentField({ label, value, onChange, stops }) {
  return <Field label={label}>{props => <select {...props} value={value} onChange={event => onChange(event.target.value)}>
    <option value="">Full route default</option>
    {stops.map(({ code, name }) => <option key={code} value={code}>{name} ({code})</option>)}
  </select>}</Field>;
}

export default function Reserve() {
  const { journeyId } = useParams();
  const [params] = useSearchParams();
  return <Reservation key={journeyId + '?' + params} journeyId={journeyId} params={params} />;
}

function Reservation({ journeyId, params }) {
  const train = params.get('train');
  const coaches = useResource(isId(train) ? '/coaches/' + train : null);
  const route = useResource(isId(train) ? '/trains/' + train + '/route' : null);
  const list = coaches.data?.data || [];
  const classes = [...new Set(list.map(coach => coach.coach_class))];
  const [filter, setFilter] = useState(params.get('class') ? 'class:' + params.get('class') : '');
  const [manual, setManual] = useState(false);
  const [from, setFrom] = useState(params.get('from') || '');
  const [to, setTo] = useState(params.get('to') || '');
  const [revision, setRevision] = useState(0);

  if (!isId(journeyId) || !isId(train)) return <section className="wrap page">
    <PageHeading title="Choose a journey" description="Start with train search to pick a dated journey." /><Link to="/">Find trains</Link>
  </section>;

  const activeFilter = filter || (classes[0] && 'class:' + classes[0]);
  const [kind, choice] = activeFilter?.split(':') || [];
  const automaticClass = kind === 'class' ? choice : list.find(coach => String(coach.id) === choice)?.coach_class;
  const query = new URLSearchParams(choice ? { [kind === 'class' ? 'coachClass' : 'coachId']: choice } : {});
  if (from && to) { query.set('from', from); query.set('to', to); }
  const stops = route.data?.data.stops || [...new Set([from, to].filter(Boolean))].map(code => ({ code, name: code }));
  const mismatch = Boolean(from) !== Boolean(to) || Boolean(from && from === to);
  const path = choice && !mismatch ? `/journeys/${journeyId}/seats?${query}` : null;

  return <section className="wrap page">
    <Link className="back" to={'/trains?' + new URLSearchParams({ from: params.get('from') || '', to: params.get('to') || '', date: params.get('date') || '' })}>← Search results</Link>
    <PageHeading title={manual ? 'Select your berths' : 'Reserve your journey'} description={`${params.get('name') || 'Train ' + train} · Journey ${journeyId}`}>
      <Button variant="outline" onClick={() => setManual(!manual)}>{manual ? 'Automatic allocation' : 'Manual berth selection'}</Button>
    </PageHeading>
    <div className="card panel">
      <div className="filter-grid">
        <Field label="Coach or class">{props => <select {...props} value={activeFilter || ''} disabled={!classes.length} onChange={event => setFilter(event.target.value)}>
          {!classes.length && <option value="">No coaches loaded</option>}
          <optgroup label="By class">{classes.map(item => <option key={item} value={'class:' + item}>{item} · All coaches</option>)}</optgroup>
          {manual && <optgroup label="By coach">{list.map(item => <option key={item.id} value={'coach:' + item.id}>{item.coach_number} · {item.coach_class}</option>)}</optgroup>}
        </select>}</Field>
        <SegmentField label="Boarding station" value={from} onChange={setFrom} stops={stops} />
        <SegmentField label="Alighting station" value={to} onChange={setTo} stops={stops} />
      </div>
      <Feedback {...coaches} empty={coaches.data && !list.length ? 'This train has no configured coaches.' : null} />
      {mismatch && <Feedback error="Select two different stops, or clear both for the full route." />}
    </div>
    {path && (manual ? <SeatPicker key={path} path={path} journeyId={Number(journeyId)} from={from} to={to}
      revision={revision} refresh={() => setRevision(current => current + 1)} />
      : <AutomaticBooking key={path} journeyId={Number(journeyId)} from={from} to={to} coachClass={automaticClass}
      revision={revision} refresh={() => setRevision(current => current + 1)} />)}
  </section>;
}

function SeatPicker({ path, journeyId, from, to, revision, refresh }) {
  const availability = useResource(path, undefined, revision);
  const { session } = useAuth();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState([]);
  const [queue, setQueue] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const coaches = Map.groupBy(availability.data?.data || [], seat => seat.coach_number);

  function choose(seat) {
    setError(null);
    setChosen(current => current.some(item => item.seat.seat_id === seat.seat_id)
      ? current.filter(item => item.seat.seat_id !== seat.seat_id)
      : current.length < 6 ? [...current, { seat, name: '', age: '', gender: '' }] : current);
  }

  function update(index, field, value) {
    setChosen(current => current.map((entry, i) => i === index ? { ...entry, [field]: value } : entry));
  }

  async function book(event) {
    event.preventDefault();
    if (sending.current) return;
    setError(null);
    let passengers;
    try { passengers = passengerPayload(chosen); }
    catch (error) { setError(error); return; }
    sending.current = true;
    setBusy(true);
    try {
      const result = await post('/bookings', {
        journeyId, passengers, allowWaitlist: queue, ...(from && to ? { from, to } : {}),
      }, { token: session.token });
      navigate('/bookings/' + result.data.id, { state: { created: true }, replace: true });
    } catch (error) {
      setError(error);
      if (error.code === 'SEAT_CONFLICT') {
        setChosen([]);
        refresh();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <div className="booking-layout">
    <section className="card panel stack" aria-label="Seat availability">
      <div className="split"><h2>Berth availability</h2><Button variant="quiet" disabled={busy || availability.loading} onClick={() => { setChosen([]); refresh(); }}>Refresh</Button></div>
      <div className="legend"><span>Available</span><span>Selected</span><span>Unavailable</span></div>
      <Feedback {...availability} onRetry={availability.error ? refresh : undefined} empty={availability.data?.count === 0 ? 'No berths in this coach.' : null} />
      {availability.data && <p className="help">{availability.data.segment.from} → {availability.data.segment.to} · {availability.data.data.filter(seat => seat.is_available).length} available</p>}
      {Array.from(coaches, ([coach, seats]) => <div key={coach} className="coach">
        <h3>Coach {coach} <small>{seats[0].coach_class}</small></h3>
        <div className="seat-layout">{seats.toSorted((first, second) =>
          first.seat_number.localeCompare(second.seat_number, undefined, { numeric: true })
        ).map(seat => {
          const selected = chosen.some(item => item.seat.seat_id === seat.seat_id);
          return <button type="button" key={seat.seat_id} aria-pressed={selected}
            aria-label={`Coach ${coach} berth ${seat.seat_number}, ${seat.is_available ? 'available' : queue ? 'queue preference' : 'unavailable'}`}
            className={`seat ${!seat.is_available ? 'occupied' : ''} ${selected ? 'selected' : ''}`}
            disabled={busy || (!seat.is_available && !queue) || (!selected && chosen.length >= 6)}
            onClick={() => choose(seat)}><Armchair size={16} /> {seat.seat_number}{seat.berth_type ? <small>{seat.berth_type}</small> : null}</button>;
        })}</div>
      </div>)}
      <label className="check"><input type="checkbox" checked={queue} disabled={busy} onChange={event => {
        setQueue(event.target.checked);
        if (!event.target.checked) setChosen(current => current.filter(item => item.seat.is_available));
      }} /><span><strong>Accept RAC or waiting list</strong><small>A requested berth can be substituted with an available berth in the same class. RAC is standby and does not guarantee a full berth.</small></span></label>
    </section>
    <form className="card panel stack" onSubmit={book}>
      <div className="split"><h2>Passenger details</h2><span className="chip">{chosen.length} / 6</span></div>
      {!chosen.length && <p className="muted">Choose a berth to add a passenger.</p>}
      {chosen.map((entry, index) => <fieldset key={entry.seat.seat_id} className="passenger">
        <legend>Passenger {index + 1} · {entry.seat.coach_number} / {entry.seat.seat_number}</legend>
        <Field label="Passenger name">{props => <input {...props} required maxLength="100" value={entry.name} disabled={busy} onChange={event => update(index, 'name', event.target.value)} />}</Field>
        <div className="two">
          <Field label="Age">{props => <input {...props} required type="number" min="0" max="120" step="1" value={entry.age} disabled={busy} onChange={event => update(index, 'age', event.target.value)} />}</Field>
          <Field label="Gender (optional)">{props => <select {...props} value={entry.gender} disabled={busy} onChange={event => update(index, 'gender', event.target.value)}>
            <option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option>
          </select>}</Field>
        </div>
      </fieldset>)}
      <div className="split total"><span>Demo fare</span><strong>{availability.data ? fare(chosen.length * availability.data.farePerPassengerPaise / 100) : '—'}</strong></div>
      <p className="help inline">{queue ? <ShieldCheck size={17} /> : <Clock3 size={17} />} {queue ? 'Queue requests can be confirmed immediately if a berth is available.' : 'Berths are held temporarily and must be confirmed.'} No payment is collected.</p>
      <Feedback error={error} />
      <Button type="submit" disabled={!chosen.length || busy || availability.loading}>{busy ? 'Submitting…' : queue ? 'Request reservation' : 'Hold selected berths'} <ArrowRight size={17} /></Button>
    </form>
  </div>;
}

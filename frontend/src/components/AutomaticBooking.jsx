import { useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Feedback, Field } from './UI.jsx';
import { useResource } from './useResource.js';
import { useAuth } from '../context/AuthContext.jsx';
import { post } from '../services/api.js';
import { fare } from '../services/reservations.js';

const preferences = ['LOWER', 'MIDDLE', 'UPPER', 'SIDE LOWER', 'SIDE UPPER'];
const freshPassenger = () => ({ name: '', age: '', gender: '', berthPreference: '' });

export default function AutomaticBooking({ journeyId, from, to, coachClass, revision, refresh }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const segment = from && to ? { from, to } : {};
  const summary = useResource(`/journeys/${journeyId}/availability?` + new URLSearchParams(segment), undefined, revision);
  const [passengers, setPassengers] = useState(() => [freshPassenger()]);
  const [preferSameCoach, setSameCoach] = useState(true);
  const [preferNearby, setNearby] = useState(true);
  const [allConfirmed, setAllConfirmed] = useState(false);
  const [allowWaitlist, setAllowWaitlist] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const sending = useRef(false);

  const selected = summary.data?.classes.find(item => item.coachClass === coachClass);

  function update(index, field, value) {
    setPassengers(current => current.map((passenger, position) =>
      index === position ? { ...passenger, [field]: value } : passenger));
  }

  async function submit(event) {
    event.preventDefault();
    if (sending.current) return;
    setError(null);
    if (passengers.some(person => !person.name.trim() || !/^\d{1,3}$/.test(person.age) || Number(person.age) > 120)) {
      setError('Enter a name and a whole age from 0 to 120 for each passenger.');
      return;
    }
    if (!review) { setReview(true); return; }
    sending.current = true;
    setBusy(true);
    try {
      const { data } = await post('/bookings', {
        journeyId, ...segment, allowWaitlist: !allConfirmed && allowWaitlist,
        allocation: { coachClass, preferSameCoach, preferNearby, allConfirmed },
        passengers: passengers.map(person => ({
          name: person.name.trim(), age: Number(person.age), gender: person.gender || null,
          berthPreference: person.berthPreference || null,
        })),
      }, { token: session.token });
      navigate('/bookings/' + data.id, { state: { created: true }, replace: true });
    } catch (failure) {
      setError(failure);
      if (failure.status === 409) refresh();
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  return <form className="card panel stack booking-detail" onSubmit={submit}>
    <div className="split"><h2>{review ? 'Review booking' : 'Passenger details'}</h2><span className="chip">{coachClass} · {passengers.length} / 6</span></div>
    <Feedback {...summary} />
    {selected && <p>{selected.available} berths available · RAC {summary.data.queue.racAvailable} slots free · WL {summary.data.queue.waitlisted} waiting across the journey.</p>}
    {!review && <>
      {passengers.map((person, index) => <fieldset key={index} className="passenger">
        <legend>Passenger {index + 1}</legend>
        <Field label="Passenger name">{props => <input {...props} required maxLength="100" value={person.name}
          onChange={event => update(index, 'name', event.target.value)} />}</Field>
        <div className="two">
          <Field label="Age">{props => <input {...props} required type="number" min="0" max="120" step="1" value={person.age}
            onChange={event => update(index, 'age', event.target.value)} />}</Field>
          <Field label="Gender (optional)">{props => <select {...props} value={person.gender}
            onChange={event => update(index, 'gender', event.target.value)}>
            <option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option>
          </select>}</Field>
        </div>
        <Field label="Berth preference">{props => <select {...props} value={person.berthPreference}
          onChange={event => update(index, 'berthPreference', event.target.value)}>
          <option value="">No preference</option>
          {preferences.filter(type => coachClass !== '2A' || type !== 'MIDDLE').map(type => <option key={type}>{type}</option>)}
        </select>}</Field>
      </fieldset>)}
      <div className="actions">
        <Button variant="outline" disabled={passengers.length >= 6} onClick={() => setPassengers([...passengers, freshPassenger()])}>Add passenger</Button>
        {passengers.length > 1 && <Button variant="quiet" onClick={() => setPassengers(passengers.slice(0, -1))}>Remove last passenger</Button>}
      </div>
      <label className="check"><input type="checkbox" checked={preferSameCoach} onChange={event => setSameCoach(event.target.checked)} /> Prefer the same coach</label>
      <label className="check"><input type="checkbox" checked={preferNearby} onChange={event => setNearby(event.target.checked)} /> Prefer nearby berths</label>
      <label className="check"><input type="checkbox" checked={allConfirmed} onChange={event => setAllConfirmed(event.target.checked)} /> Require a full berth for everyone</label>
      <label className="check"><input type="checkbox" checked={!allConfirmed && allowWaitlist} disabled={allConfirmed} onChange={event => setAllowWaitlist(event.target.checked)} /> Accept RAC and waiting list</label>
      <p className="help">Coach and berth preferences depend on available inventory.</p>
    </>}
    {review && <ul className="events">{passengers.map((person, index) => <li key={index}>
      <strong>{person.name.trim()}</strong><small>Age {person.age} · {person.berthPreference || 'No berth preference'}</small>
    </li>)}</ul>}
    <div className="split total"><span>Simulated fare</span><strong>{selected ? fare(passengers.length * summary.data.farePerPassengerPaise / 100) : '—'}</strong></div>
    {review && <p className="help">{!allConfirmed && allowWaitlist ? 'RAC or wait-list admission is allowed if full berths run out.' : 'The group needs full berths before confirmation.'} No payment is collected.</p>}
    <Feedback error={error} />
    <div className="actions">{review && <Button variant="outline" disabled={busy} onClick={() => setReview(false)}>Edit passengers</Button>}
      <Button type="submit" disabled={busy || summary.loading || !selected}>{busy ? 'Allocating…' : review ? 'Allocate berths' : 'Review booking'} <ArrowRight size={17} /></Button>
    </div>
  </form>;
}

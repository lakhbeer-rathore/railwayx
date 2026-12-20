import { useEffect, useState } from 'react';
import { ArrowDownRight, Clock3, Gauge, MapPin, Radio } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button, Feedback, Field, PageHeading } from '../components/UI.jsx';
import { useResource } from '../components/useResource.js';
import { formatTimestamp, isId } from '../services/reservations.js';
import { watchJourney } from '../services/tracking.js';

export default function Tracking() {
  const [params, setParams] = useSearchParams();
  const [value, setValue] = useState(params.get('journey') || '');
  const [error, setError] = useState('');
  const id = params.get('journey');
  return <section className="wrap page">
    <PageHeading title="Track a journey" description="Follow a train’s simulated progress using its journey ID." />
    <form className="card panel pnr-form" onSubmit={event => {
      event.preventDefault();
      if (!isId(value)) { setError('Enter a positive journey ID.'); return; }
      setError('');
      setParams({ journey: value });
    }}>
      <Field label="Journey ID">{props => <input {...props} required inputMode="numeric" value={value} onChange={event => setValue(event.target.value)} />}</Field>
      <Button type="submit"><Radio size={17} /> Open journey</Button>
      <Feedback error={error} />
    </form>
    {isId(id) && <JourneyTracker key={id} id={Number(id)} />}
  </section>;
}

function JourneyTracker({ id }) {
  const snapshot = useResource('/tracking/' + id);
  const route = useResource('/tracking/' + id + '/progress');
  const [live, setLive] = useState(false);
  const [position, setPosition] = useState(null);
  const [connection, setConnection] = useState('Snapshot');
  const [error, setError] = useState('');
  const [events, setEvents] = useState([]);
  const current = position || snapshot.data?.data;
  const stops = route.data?.data.stops || [];

  useEffect(() => {
    if (!live) return;
    return watchJourney(id, {
      connection: setConnection, error: setError, snapshot: setPosition,
      station: (type, data) => setEvents(current => [{ ...data, type }, ...current].slice(0, 10)),
    });
  }, [id, live]);

  function toggle() {
    setConnection(live ? 'Unsubscribed' : 'Connecting');
    setError('');
    setLive(!live);
  }

  return <div className="stack tracking">
    <Feedback {...snapshot} />
    {current && <>
      <section className="card panel tracking-summary">
        <div className="split"><div><span className="chip">{current.source === 'HISTORICAL_TIMETABLE' ? 'Historical timetable simulation' : 'Simulated tracking'}</span><h2>Journey {id}</h2></div>
          <div className="actions"><span className="connection" role="status"><span />{connection}</span>
            <Button variant={live ? 'outline' : 'primary'} onClick={toggle}><Radio size={17} />{live ? 'Unsubscribe' : 'Subscribe'}</Button></div>
        </div>
        <Feedback error={error} />
        <div className="tracking-stats">
          <Metric icon={MapPin} label="Last station" value={current.lastStation?.name || '—'} />
          <Metric icon={ArrowDownRight} label="Next station" value={current.nextStation?.name || '—'} />
          <Metric icon={Gauge} label="Estimated speed" value={current.speedKmh + ' km/h'} />
          <Metric icon={Clock3} label="Estimated arrival" value={current.estimatedArrivalAt ? formatTimestamp(current.estimatedArrivalAt) + ' IST' : '—'} />
        </div>
        <div className="split"><strong>{current.movementStatus.replaceAll('_', ' ')}</strong><span>{current.progressPercent}% complete</span></div>
        <progress aria-label="Journey progress" max="100" value={current.progressPercent} />
        <p className="help">{current.distanceTravelledKm != null ? `${current.distanceTravelledKm} km along route · ` : ''}
          Simulated delay {current.delayMinutes} min{current.etaSeconds !== null && ` · ETA in ${current.etaSeconds} s`}</p>
      </section>
      <div className="tracking-layout">
        <article className="card panel stack"><h2>Route timeline</h2>
          <Feedback {...route} />
          <ol className="timeline">{stops.map(stop => {
            const last = current.lastStation?.sequence;
            const arrived = stop.sequence === last && current.movementStatus === 'AT_STATION';
            const passed = current.movementStatus === 'COMPLETED' || stop.sequence < last;
            return <li className={arrived ? 'current' : passed ? 'passed' : ''} key={stop.sequence}>
              <div><strong>{stop.name}</strong><small>{stop.code}{stop.distanceKm != null && ` · ${stop.distanceKm} km`}</small>
                {stop.scheduledArrivalAt && <small>Arrives {formatTimestamp(stop.scheduledArrivalAt)} IST</small>}
                {stop.scheduledDepartureAt && <small>Departs {formatTimestamp(stop.scheduledDepartureAt)} IST</small>}</div>
              <span>{arrived ? 'At station' : passed ? 'Passed' : stop.sequence === last ? 'Last reported' : 'Upcoming'}</span>
            </li>;
          })}</ol>
        </article>
        <article className="card panel stack"><h2>Station updates</h2>
          {!events.length && <p className="muted">Arrival and departure events will appear during the simulation.</p>}
          <ul className="events">{events.map((event, index) => <li key={event.type + event.simulatedAt + index}>
            <strong>{event.type === 'arrival' ? 'Arrived at' : 'Departed from'} {event.station.name}</strong>
            <small>{formatTimestamp(event.simulatedAt)} IST</small>
          </li>)}</ul>
        </article>
      </div>
    </>}
  </div>;
}

function Metric({ icon: Icon, label, value }) {
  return <div><Icon size={19} /><span>{label}</span><strong>{value}</strong></div>;
}

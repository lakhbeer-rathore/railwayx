import { useState } from 'react';
import { ArrowRight, CalendarDays, MapPinned, Ticket, TrainFront } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import SearchForm from '../components/SearchForm.jsx';
import { Feedback, PageHeading } from '../components/UI.jsx';
import { useResource } from '../components/useResource.js';
import { fare, formatDate, formatTime } from '../services/reservations.js';

export function Home() {
  return <>
    <section className="hero">
      <div className="wrap hero-copy">
        <h1>Book your<br />next train.</h1>
        <p>Search the timetable and book up to six passengers under one PNR.</p>
      </div>
    </section>
    <div className="wrap home-content">
      <SearchForm />
      <section className="shortcuts" aria-label="Journey tools">
        <Shortcut icon={Ticket} title="My bookings" to="/bookings">Review, confirm or cancel your reservations.</Shortcut>
        <Shortcut icon={MapPinned} title="Find by PNR" to="/pnr">Look up a booking made on your account.</Shortcut>
      </section>
    </div>
  </>;
}

function Shortcut({ icon: Icon, title, to, children }) {
  return <Link className="card shortcut" to={to}>
    <span className="tile-icon"><Icon size={22} /></span>
    <span><strong>{title}</strong><small>{children}</small></span>
    <ArrowRight className="shortcut-arrow" size={18} />
  </Link>;
}

function JourneyResult({ train, selectedClass }) {
  const segment = new URLSearchParams({ from: train.from, to: train.to });
  const inventory = useResource(train.journey_id ? `/journeys/${train.journey_id}/availability?${segment}` : null);
  const query = new URLSearchParams({ ...Object.fromEntries(segment), train: train.id,
    date: train.boarding_date || '', name: train.name });
  const extendedTiming = train.duration_minutes !== null && train.duration_minutes >= 0;
  return <article className="card journey">
    <header><span className="tile-icon"><TrainFront size={21} /></span><div><h2>{train.name}</h2><p>Train {train.reference_number || train.train_number} · {train.journey_id ? 'Simulated reservations' : 'Historical reference'}</p></div></header>
    <div className="journey-route">
      <div><strong>{formatTime(train.departure_time)}</strong><span>{train.from}</span></div>
      <div className="route-line"><span /><ArrowRight size={16} /><span /></div>
      <div><strong>{formatTime(train.arrival_time)}</strong><span>{train.to}{train.arrival_day > train.departure_day && ` · +${train.arrival_day - train.departure_day} day`}</span></div>
    </div>
    <p className="help inline"><CalendarDays size={15} />{train.boarding_date ? `Boards ${formatDate(train.boarding_date)} · ` : ''}
      {train.journey_date && train.journey_date !== train.boarding_date ? `Origin ${formatDate(train.journey_date)} · ` : ''}
      {extendedTiming ? `${Math.floor(train.duration_minutes / 60)}h ${train.duration_minutes % 60}m · ` : ''}
      {train.distance_km !== null ? `${train.distance_km} km · ` : ''}IST</p>
    <div className="actions"><Link className="button quiet" to={'/trains/' + train.id + '/route'}>View scheduled stops</Link></div>
    {train.journey_id && <div className="journey-classes">
      <Feedback {...inventory} />
      {inventory.data?.classes.filter(item => !selectedClass || item.coachClass === selectedClass).map(({ coachClass, available }) => <div key={coachClass} className="class-card">
        <strong>{coachClass}</strong><small>{available} available · {fare(inventory.data.farePerPassengerPaise / 100)} per passenger</small>
        <Link className="button primary" to={'/reserve/' + train.journey_id + '?' + new URLSearchParams({ ...Object.fromEntries(query), class: coachClass })}>Book now <ArrowRight size={16} /></Link>
      </div>)}
      {selectedClass && inventory.data && !inventory.data.classes.some(item => item.coachClass === selectedClass) && <p className="help">This journey has no {selectedClass} inventory.</p>}
      {inventory.data && <p className="help">Shared journey queue · RAC {inventory.data.queue.racAvailable} slots free · WL {inventory.data.queue.waitlisted} waiting. Berth counts can change before booking.</p>}
    </div>}
  </article>;
}

export function TrainRoute() {
  const { id } = useParams();
  const route = useResource('/trains/' + id + '/route');
  const { train,stops } = route.data?.data || {};
  const stopTime = (time,day) => time ? formatTime(time) + (day ? ' (+' + day + 'd)' : '') : '—';
  return <section className="wrap page">
    <Link className="back" to="/">Find trains</Link>
    <PageHeading title={train?.name || 'Scheduled stops'} description={train
      ? 'Train ' + (train.reference_number || train.train_number) + ' · RailwayX timetable · IST'
      : 'Ordered stops and times'} />
    <Feedback {...route} empty={stops?.length === 0 ? 'No scheduled stops are available.' : null} />
    {stops?.length > 0 && <ol className="card panel route-timetable">{stops.map(stop => <li key={stop.sequence}>
      <strong>{stop.name} ({stop.code})</strong>
      <span>Arrive {stopTime(stop.arrival_time,stop.arrival_day)} · Depart {stopTime(stop.departure_time,stop.departure_day)}
        {stop.distance_km != null && ' · ' + stop.distance_km + ' km'}</span>
    </li>)}</ol>}
  </section>;
}

export function SearchResults() {
  const [params] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const form = Object.fromEntries(['from', 'to', 'date'].map(key => [key, params.get(key) || '']));
  const selectedClass = params.get('class');
  const valid = Object.values(form).every(Boolean);
  const results = useResource(valid ? '/trains/search?' + new URLSearchParams({ ...form, dateKind: 'boarding', includeReference: 'true' }) : null, undefined, revision);
  return <section className="wrap page">
    <PageHeading title="Train journeys" description={valid ? `${form.from} → ${form.to} · ${formatDate(form.date)}` : 'Choose stations and an origin date to start.'} />
    <SearchForm key={params.toString()} initial={{ ...form,class:selectedClass }} compact />
    <div className="section-top"><h2>Search results</h2>{results.data && <p>{results.data.count} journeys</p>}</div>
    <Feedback {...results} onRetry={results.error ? () => setRevision(revision + 1) : undefined}
      empty={results.data?.count === 0 ? 'No scheduled journeys match this route and origin date.' : null} />
    <div className="stack">{results.data?.data.map(train => <JourneyResult key={train.journey_id || 'reference-' + train.id} train={train} selectedClass={selectedClass} />)}</div>
  </section>;
}

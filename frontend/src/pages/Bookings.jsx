import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock3, Download, RefreshCw, Search, Ticket } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Button, Feedback, Field, PageHeading, Status } from '../components/UI.jsx';
import { useResource } from '../components/useResource.js';
import { useAuth } from '../context/AuthContext.jsx';
import { get, patch, post } from '../services/api.js';
import { fare, formatTimestamp, holdDeadline, isId } from '../services/reservations.js';

export function History() {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const cursor = params.get('beforeId');
  const history = useResource('/bookings?limit=10' + (cursor ? '&beforeId=' + encodeURIComponent(cursor) : ''), session.token);
  return <section className="wrap page">
    <PageHeading title="My bookings" description="View your reservation history and open a booking for passenger details.">
      <Link className="button outline" to="/pnr"><Search size={17} /> Find by PNR</Link>
    </PageHeading>
    <Feedback {...history} empty={history.data && !history.data.data.length ? 'No bookings on this page.' : null} />
    <div className="stack">{history.data?.data.map(booking => <article className="card history-row" key={booking.id}>
      <span className="tile-icon"><Ticket size={20} /></span>
      <div><Link className="booking-link" to={'/bookings/' + booking.id}>PNR {booking.pnr}</Link>
        <p>Booking #{booking.id} · Journey {booking.journey_id}</p><small>{formatTimestamp(booking.booked_at)} IST</small></div>
      <Status value={booking.booking_status} />
      <div className="actions">
        <Link className="button quiet" to={'/bookings/' + booking.id}>View booking <ArrowRight size={16} /></Link>
        {booking.booking_status !== 'PENDING' && <TicketDownload booking={booking} token={session.token} />}
      </div>
    </article>)}</div>
    <div className="actions paging">
      {cursor && <Button variant="outline" onClick={() => setParams({})}>Most recent</Button>}
      {history.data?.nextBeforeId && <Button onClick={() => setParams({ beforeId: history.data.nextBeforeId })}>Older bookings <ArrowRight size={16} /></Button>}
    </div>
  </section>;
}

export function Pnr() {
  const [value, setValue] = useState('');
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState('');
  const pnr = params.get('code');
  return <section className="wrap page">
    <PageHeading title="Find by PNR" description="Enter a PNR from a reservation made on your account." />
    <form className="card panel pnr-form" onSubmit={event => {
      event.preventDefault();
      const code = value.trim().toUpperCase();
      if (!/^[A-Z0-9]{6,20}$/.test(code)) { setError('Enter a PNR of 6 to 20 letters or digits.'); return; }
      setError('');
      setParams({ code });
    }}>
      <Field label="PNR">{props => <input {...props} required maxLength="20" name="pnr" value={value} onChange={event => setValue(event.target.value)} />}</Field>
      <Button type="submit"><Search size={17} /> Find booking</Button>
      <Feedback error={error} />
    </form>
    {pnr && <BookingDetails key={pnr} path={'/bookings/pnr/' + encodeURIComponent(pnr)} />}
  </section>;
}

export function Booking() {
  const { id } = useParams();
  const { state } = useLocation();
  return <section className="wrap page">
    <Link className="back" to="/bookings">← My bookings</Link>
    <PageHeading title="Booking details" />
    {state?.created && <p className="feedback success" role="status">Reservation created. Check its status below.</p>}
    {isId(id) ? <BookingDetails key={id} path={'/bookings/' + id} /> : <Feedback error="Enter a valid booking ID." />}
  </section>;
}

function TicketDownload({ booking,token }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(null);
  async function download() {
    setBusy(true);
    setError(null);
    try {
      const payload = await get('/bookings/' + booking.id + '/ticket', { token,responseType:'blob' });
      const url = URL.createObjectURL(payload);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'RailwayX-' + booking.pnr + '.pdf';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure.status === 409 ? 'Confirm the hold before downloading the ticket.' : failure);
    } finally { setBusy(false); }
  }
  return <div><Button variant="outline" disabled={busy} onClick={download}><Download size={16} /> {busy ? 'Preparing ticket…' : 'Download PDF'}</Button>
    <Feedback error={error} /></div>;
}

function BookingDetails({ path }) {
  const { session } = useAuth();
  const [revision, setRevision] = useState(0);
  const result = useResource(path, session.token, revision);
  const booking = result.data?.data;
  const deadline = holdDeadline(booking);
  const [clock, setClock] = useState(Date.now());
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [cancel, setCancel] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - clock) / 1000)) : null;
  const eligible = booking?.passengers.filter(p => ['HELD','CONFIRMED','RAC','WAITLISTED'].includes(p.reservation_status)) || [];
  const refund = eligible.reduce((sum,p) => sum + (selected.includes(p.passenger_id) ? p.fare_paise : 0),0);
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setClock(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  async function change(action) {
    if (!booking || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const result = action === 'cancel'
        ? await post(`/bookings/${booking.id}/cancel-passengers`, { passengerIds:selected }, { token:session.token })
        : await patch(`/bookings/${booking.id}/confirm`, { token:session.token });
      setNotice(result.message);
      setRevision(current => current + 1);
    } catch (error) {
      setError(error);
      if (error.status === 409) setRevision(current => current + 1);
    } finally {
      setCancel(false);
      setSelected([]);
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <div className="stack booking-detail">
    {notice && <div className="feedback success" role="status">{notice}</div>}
    <Feedback error={error || result.error} loading={result.loading} onRetry={result.error ? () => setRevision(revision + 1) : undefined} />
    {booking && <>
      <article className="card panel stack">
        <div className="split"><h2>PNR {booking.pnr}</h2><Status value={booking.booking_status} /></div>
        {booking.cancelled_passengers > 0 && booking.booking_status !== 'CANCELLED' &&
          <p className="feedback">Partially cancelled · {booking.cancelled_passengers} passenger(s) cancelled</p>}
        <div className="detail-grid">
          <div><small>Train and journey</small><strong>{booking.train ? `${booking.train.number} · ${booking.train.name}` : `Journey ${booking.journey_id}`}</strong>
            {booking.train && <small>Boarding date {booking.train.boarding_date}</small>}</div>
          <div><small>Travel segment</small><strong>{booking.segment?.from || 'Origin'} → {booking.segment?.to || 'Destination'}</strong></div>
          <div><small>Original simulated fare</small><strong>{fare(booking.total_amount)}</strong>
            <small>Active fare {fare(booking.fare.active_paise / 100)}</small>
            <small>Simulated refunds {fare(booking.fare.refund_paise / 100)}</small></div>
        </div>
        {seconds !== null && <div className="feedback"><Clock3 size={18} />{seconds ? `Hold expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Hold deadline has passed. Refresh for the latest state.'}</div>}
        <div className="actions">
          <Button variant="outline" disabled={busy} onClick={() => setRevision(revision + 1)}><RefreshCw size={16} /> Refresh status</Button>
          {booking.booking_status === 'PENDING' && <Button disabled={busy || !seconds} onClick={() => change('confirm')}>Confirm booking (simulation)</Button>}
          {booking.booking_status !== 'PENDING' && <TicketDownload booking={booking} token={session.token} />}
          {['PENDING', 'CONFIRMED', 'PARTIAL', 'RAC', 'WAITLISTED'].includes(booking.booking_status) &&
            <Button variant="danger" disabled={busy || cancel || !eligible.length} onClick={() => setCancel(true)}>Cancel passengers</Button>}
        </div>
        {cancel && <div className="cancel-confirm">
          <fieldset className="stack"><legend>Choose passengers to cancel</legend>
            {eligible.map(p => <label className="check" key={p.passenger_id}><input type="checkbox" disabled={busy}
              checked={selected.includes(p.passenger_id)} onChange={event => setSelected(event.target.checked
                ? [...selected,p.passenger_id] : selected.filter(id => id !== p.passenger_id))} />
              {p.name} · {fare(p.fare_paise / 100)}</label>)}
            <Button variant="outline" disabled={busy} onClick={() => setSelected(eligible.map(p => p.passenger_id))}>Select all remaining</Button>
          </fieldset>
          <p>Simulated refund {fare(refund / 100)} · No cancellation fee</p>
          <div className="actions"><Button variant="outline" disabled={busy} onClick={() => { setCancel(false); setSelected([]); }}>Keep booking</Button>
            <Button variant="danger" disabled={busy || !selected.length} onClick={() => change('cancel')}>Confirm cancellation</Button></div>
        </div>}
      </article>
      <article className="card panel stack"><h2>Passengers</h2>
        {booking.passengers.map(passenger => <div className="passenger-row" key={passenger.passenger_id}>
          <div><strong>{passenger.name}</strong><p>Age {passenger.age}{passenger.gender ? ' · ' + passenger.gender : ''}</p></div>
          <div><Status value={passenger.reservation_status} />
            {passenger.coach_class && <p>{passenger.coach_class}{passenger.coach_number && ` · Coach ${passenger.coach_number} · Berth ${passenger.seat_number}`}{passenger.berth_type && ` · ${passenger.berth_type}`}</p>}
            {passenger.reservation_status === 'RAC' && <p>Standby slot {passenger.rac_slot} · Full berth pending</p>}
            {passenger.waitlist_position !== null && <p>Queue position {passenger.waitlist_position}</p>}
          </div>
        </div>)}
      </article>
    </>}
  </div>;
}

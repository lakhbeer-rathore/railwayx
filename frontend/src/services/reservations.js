export const statusLabel = status => ({
  PENDING: 'On hold', PARTIAL: 'Partially confirmed', RAC: 'RAC standby',
  WAITLISTED: 'Waitlisted', HELD: 'Held', CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled', EXPIRED: 'Expired', RELEASED: 'Released', FAILED: 'Failed',
})[status] ?? status ?? 'Unknown';

export function holdDeadline(booking) {
  if (booking?.booking_status !== 'PENDING') return null;
  const deadlines = booking.passengers
    .filter(passenger => passenger.seat_assignment_status === 'HELD' && passenger.hold_expires_at)
    .map(passenger => Date.parse(passenger.hold_expires_at)).filter(Number.isFinite);
  return deadlines.length ? Math.min(...deadlines) : null;
}

export const formatTime = value => value ? value.slice(0, 5) : '—';
export const formatDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '')
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : '—';
export const formatTimestamp = value => value
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value))
  : '—';
export const fare = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
export const isId = value => /^\d+$/.test(String(value)) && Number(value) > 0 && Number(value) <= 2147483647;

export function passengerPayload(entries) {
  if (!entries.length || entries.length > 20) throw new Error('Select 1 to 20 berths.');
  return entries.map(({ seat, name, age, gender }) => {
    const trimmed = name.trim();
    const years = Number(age);
    if (!trimmed || trimmed.includes('\0') || [...trimmed].length > 100 ||
        !/^\d{1,3}$/.test(age) || years > 120) {
      throw new Error('Enter a name and a whole age from 0 to 120 for every passenger.');
    }
    return { seatId: seat.seat_id, name: trimmed, age: years, gender: gender || null };
  });
}

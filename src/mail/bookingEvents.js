async function enqueueBookingMail(client, kind, bookingId, passengerIds = []) {
  const ordered = [...passengerIds].sort((a,b) => a-b);
  const eventKey = [kind,bookingId,...ordered].join(":");
  await client.query(`INSERT INTO booking_mail_outbox(event_key,kind,booking_id,passenger_ids)
    VALUES($1,$2,$3,$4) ON CONFLICT(event_key) DO NOTHING`,
  [eventKey,kind,bookingId,ordered]);
}

module.exports = { enqueueBookingMail };

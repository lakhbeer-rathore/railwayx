ALTER TABLE booking_passengers ADD CONSTRAINT booking_passengers_id_booking_key UNIQUE (id, booking_id);

CREATE TABLE passenger_cancellations (
  passenger_id integer PRIMARY KEY,
  booking_id integer NOT NULL,
  fare_paise bigint NOT NULL CHECK (fare_paise >= 0),
  fee_paise bigint NOT NULL CHECK (fee_paise >= 0),
  refund_paise bigint NOT NULL CHECK (refund_paise >= 0),
  cancelled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (passenger_id,booking_id) REFERENCES booking_passengers(id,booking_id),
  CHECK (fare_paise = fee_paise + refund_paise)
);
CREATE INDEX passenger_cancellations_booking ON passenger_cancellations(booking_id);

CREATE TABLE booking_mail_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  booking_id integer NOT NULL REFERENCES bookings(id),
  kind text NOT NULL CHECK (kind IN ('BOOKING_CONFIRMED','CANCELLATION_PARTIAL','CANCELLATION_FULL','RAC_PROMOTION','BERTH_PROMOTION')),
  passenger_ids integer[] NOT NULL DEFAULT '{}',
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','SENDING','SENT','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_id uuid,
  lease_until timestamptz,
  finished_at timestamptz,
  CHECK ((state = 'SENDING') = (lease_id IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((state IN ('SENT','FAILED')) = (finished_at IS NOT NULL))
);
CREATE INDEX booking_mail_due ON booking_mail_outbox(next_attempt_at,id) WHERE state='PENDING';
CREATE INDEX booking_mail_lease ON booking_mail_outbox(lease_until,id) WHERE state='SENDING';
CREATE INDEX booking_mail_finished ON booking_mail_outbox(finished_at) WHERE state IN ('SENT','FAILED');

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

ALTER TABLE public.bookings ADD COLUMN travel_segment int4range;
ALTER TABLE public.booking_passengers ADD COLUMN travel_segment int4range;

WITH route_bounds AS (
    SELECT train_id, min(sequence) AS first_stop, max(sequence) AS last_stop
    FROM public.train_stations
    GROUP BY train_id
)
UPDATE public.bookings b
SET travel_segment = CASE
    WHEN r.first_stop < r.last_stop THEN int4range(r.first_stop, r.last_stop, '[)')
    ELSE int4range(NULL, NULL, '()')
END
FROM public.train_journeys j
LEFT JOIN route_bounds r ON r.train_id = j.train_id
WHERE b.journey_id = j.id;

UPDATE public.booking_passengers bp
SET travel_segment = b.travel_segment
FROM public.bookings b
WHERE b.id = bp.booking_id AND b.journey_id = bp.journey_id;

ALTER TABLE public.bookings
    ALTER COLUMN travel_segment SET NOT NULL,
    ADD CONSTRAINT bookings_nonempty_segment CHECK (NOT isempty(travel_segment)),
    ADD CONSTRAINT bookings_id_journey_segment_key UNIQUE (id, journey_id, travel_segment);

ALTER TABLE public.booking_passengers
    ALTER COLUMN travel_segment SET NOT NULL,
    ADD CONSTRAINT booking_passengers_booking_segment_fkey FOREIGN KEY
        (booking_id, journey_id, travel_segment)
        REFERENCES public.bookings (id, journey_id, travel_segment),
    ADD CONSTRAINT ex_active_journey_seat_segment EXCLUDE USING gist
        (journey_id WITH =, seat_id WITH =, travel_segment WITH &&)
        WHERE (seat_id IS NOT NULL AND seat_assignment_status IN ('HELD', 'CONFIRMED'));

-- PostgreSQL builds and validates the exclusion constraint before this statement.
DROP INDEX public.uq_active_journey_seat;

ALTER TABLE public.train_journeys
    ADD COLUMN rac_capacity smallint NOT NULL DEFAULT 2 CHECK (rac_capacity BETWEEN 0 AND 100);

ALTER TABLE public.bookings
    DROP CONSTRAINT bookings_booking_status_check,
    ADD CONSTRAINT bookings_booking_status_check CHECK (
        booking_status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'FAILED', 'EXPIRED',
                           'PARTIAL', 'RAC', 'WAITLISTED')
    );

ALTER TABLE public.booking_passengers
    ADD COLUMN requested_coach_class varchar(20),
    ADD COLUMN requested_seat_id integer REFERENCES public.seats(id),
    ADD COLUMN rac_slot smallint,
    DROP CONSTRAINT booking_passengers_seat_assignment_status_check,
    ADD CONSTRAINT booking_passengers_seat_assignment_status_check CHECK (
        seat_assignment_status IN ('HELD', 'CONFIRMED', 'RELEASED', 'RAC', 'WAITLISTED')
    ),
    ADD CONSTRAINT booking_passengers_queue_state_check CHECK (
        (seat_assignment_status NOT IN ('RAC', 'WAITLISTED') OR
          (seat_id IS NULL AND hold_expires_at IS NULL AND requested_coach_class IS NOT NULL
           AND requested_seat_id IS NOT NULL))
        AND CASE WHEN seat_assignment_status = 'RAC'
            THEN rac_slot IS NOT NULL AND rac_slot BETWEEN 1 AND 100
            ELSE rac_slot IS NULL
        END
    );

CREATE UNIQUE INDEX uq_active_journey_rac_slot
    ON public.booking_passengers (journey_id, rac_slot) WHERE seat_assignment_status = 'RAC';

CREATE INDEX idx_passengers_reservation_queue
    ON public.booking_passengers (journey_id, seat_assignment_status, id)
    WHERE seat_assignment_status IN ('RAC', 'WAITLISTED');

CREATE FUNCTION public.validate_rac_slot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    capacity integer;
BEGIN
    IF NEW.rac_slot IS NOT NULL THEN
        SELECT rac_capacity INTO capacity FROM public.train_journeys
        WHERE id = NEW.journey_id FOR UPDATE;
        IF NEW.rac_slot > capacity THEN
            RAISE EXCEPTION 'RAC slot exceeds journey capacity' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_rac_slot
    BEFORE INSERT OR UPDATE OF rac_slot, journey_id ON public.booking_passengers
    FOR EACH ROW EXECUTE FUNCTION public.validate_rac_slot();

CREATE FUNCTION public.validate_rac_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.rac_capacity < OLD.rac_capacity AND EXISTS (
        SELECT 1 FROM public.booking_passengers
        WHERE journey_id = NEW.id AND seat_assignment_status = 'RAC' AND rac_slot > NEW.rac_capacity
    ) THEN
        RAISE EXCEPTION 'RAC capacity would remove an occupied slot' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_rac_capacity
    BEFORE UPDATE OF rac_capacity ON public.train_journeys
    FOR EACH ROW EXECUTE FUNCTION public.validate_rac_capacity();

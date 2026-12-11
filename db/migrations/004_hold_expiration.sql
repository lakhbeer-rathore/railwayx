ALTER TABLE public.bookings
    DROP CONSTRAINT bookings_booking_status_check,
    ADD CONSTRAINT bookings_booking_status_check CHECK (
        booking_status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'FAILED', 'EXPIRED')
    );

CREATE INDEX idx_passengers_held_deadline
    ON public.booking_passengers (hold_expires_at, journey_id, booking_id)
    WHERE seat_assignment_status = 'HELD' AND hold_expires_at IS NOT NULL;

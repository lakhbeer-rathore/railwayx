-- PostgreSQL 18 baseline captured from the Phase 1 schema.

CREATE FUNCTION public.validate_passenger_seat_train() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    journey_train_id INTEGER;
    seat_train_id INTEGER;
BEGIN
    -- Unassigned passengers are allowed.
    IF NEW.seat_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT tj.train_id, c.train_id
    INTO journey_train_id, seat_train_id
    FROM train_journeys tj
    JOIN seats s
        ON s.id = NEW.seat_id
    JOIN coaches c
        ON c.id = s.coach_id
    WHERE tj.id = NEW.journey_id;

    IF journey_train_id IS DISTINCT FROM seat_train_id THEN
        RAISE EXCEPTION
            'Selected seat does not belong to the journey train';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TABLE public.booking_passengers (
    id integer NOT NULL,
    booking_id integer NOT NULL,
    journey_id integer NOT NULL,
    seat_id integer,
    passenger_name character varying(100) NOT NULL,
    age integer NOT NULL,
    gender character varying(20),
    seat_assignment_status character varying(20) DEFAULT 'HELD'::character varying NOT NULL,
    hold_expires_at timestamp with time zone,
    CONSTRAINT booking_passengers_age_check CHECK (((age >= 0) AND (age <= 120))),
    CONSTRAINT booking_passengers_seat_assignment_status_check CHECK (((seat_assignment_status)::text = ANY ((ARRAY['HELD'::character varying, 'CONFIRMED'::character varying, 'RELEASED'::character varying])::text[])))
);

ALTER TABLE public.booking_passengers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.booking_passengers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.bookings (
    id integer NOT NULL,
    user_id integer NOT NULL,
    journey_id integer NOT NULL,
    pnr character varying(20) NOT NULL,
    booking_status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    total_amount numeric(10,2) NOT NULL,
    booked_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT bookings_booking_status_check CHECK (((booking_status)::text = ANY ((ARRAY['PENDING'::character varying, 'CONFIRMED'::character varying, 'CANCELLED'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT bookings_total_amount_check CHECK ((total_amount >= (0)::numeric))
);

ALTER TABLE public.bookings ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.bookings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.coaches (
    id integer NOT NULL,
    train_id integer NOT NULL,
    coach_number character varying(10) NOT NULL,
    coach_class character varying(20) NOT NULL,
    coach_type character varying(30) NOT NULL,
    capacity integer NOT NULL,
    CONSTRAINT coaches_capacity_check CHECK ((capacity > 0))
);

ALTER TABLE public.coaches ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.coaches_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.seats (
    id integer NOT NULL,
    coach_id integer NOT NULL,
    seat_number character varying(10) NOT NULL,
    berth_type character varying(10),
    seat_type character varying(20) NOT NULL
);

ALTER TABLE public.seats ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.seats_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.stations (
    id integer NOT NULL,
    code character varying(10) NOT NULL,
    name character varying(100) NOT NULL,
    city character varying(100) NOT NULL,
    state character varying(100) NOT NULL
);

ALTER TABLE public.stations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.stations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.train_journeys (
    id integer NOT NULL,
    train_id integer NOT NULL,
    journey_date date NOT NULL,
    status character varying(20) DEFAULT 'SCHEDULED'::character varying NOT NULL,
    CONSTRAINT train_journeys_status_check CHECK (((status)::text = ANY ((ARRAY['SCHEDULED'::character varying, 'RUNNING'::character varying, 'COMPLETED'::character varying, 'CANCELLED'::character varying])::text[])))
);

ALTER TABLE public.train_journeys ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.train_journeys_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.train_stations (
    train_id integer NOT NULL,
    station_id integer NOT NULL,
    sequence integer NOT NULL,
    arrival_time time without time zone,
    departure_time time without time zone,
    arrival_day integer DEFAULT 0,
    departure_day integer DEFAULT 0,
    CONSTRAINT arrival_day_check CHECK ((arrival_day >= 0)),
    CONSTRAINT departure_day_check CHECK ((departure_day >= 0))
);

CREATE TABLE public.trains (
    id integer NOT NULL,
    train_number integer NOT NULL,
    name character varying(150) NOT NULL,
    type character varying(50) NOT NULL,
    speed integer,
    running_days integer[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6, 7] NOT NULL,
    CONSTRAINT trains_speed_check CHECK ((speed > 0))
);

ALTER TABLE public.trains ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trains_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.users (
    id integer NOT NULL,
    name character varying(100) NOT NULL,
    email character varying(150) NOT NULL,
    password_hash character varying(255) NOT NULL,
    phone character varying(15),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.users ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY public.booking_passengers
    ADD CONSTRAINT booking_passengers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_id_journey_id_key UNIQUE (id, journey_id);

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pnr_key UNIQUE (pnr);

ALTER TABLE ONLY public.coaches
    ADD CONSTRAINT coaches_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.coaches
    ADD CONSTRAINT coaches_train_id_coach_number_key UNIQUE (train_id, coach_number);

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_coach_id_seat_number_key UNIQUE (coach_id, seat_number);

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.stations
    ADD CONSTRAINT stations_code_key UNIQUE (code);

ALTER TABLE ONLY public.stations
    ADD CONSTRAINT stations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.train_journeys
    ADD CONSTRAINT train_journeys_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.train_journeys
    ADD CONSTRAINT train_journeys_train_id_journey_date_key UNIQUE (train_id, journey_date);

ALTER TABLE ONLY public.train_stations
    ADD CONSTRAINT train_stations_pkey PRIMARY KEY (train_id, station_id);

ALTER TABLE ONLY public.train_stations
    ADD CONSTRAINT train_stations_train_id_sequence_key UNIQUE (train_id, sequence);

ALTER TABLE ONLY public.trains
    ADD CONSTRAINT trains_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.trains
    ADD CONSTRAINT trains_train_number_key UNIQUE (train_number);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_phone_key UNIQUE (phone);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX uq_active_journey_seat ON public.booking_passengers USING btree (journey_id, seat_id) WHERE ((seat_id IS NOT NULL) AND ((seat_assignment_status)::text = ANY ((ARRAY['HELD'::character varying, 'CONFIRMED'::character varying])::text[])));

CREATE TRIGGER trg_validate_passenger_seat_train BEFORE INSERT OR UPDATE OF journey_id, seat_id ON public.booking_passengers FOR EACH ROW EXECUTE FUNCTION public.validate_passenger_seat_train();

ALTER TABLE ONLY public.booking_passengers
    ADD CONSTRAINT booking_passengers_booking_id_journey_id_fkey FOREIGN KEY (booking_id, journey_id) REFERENCES public.bookings(id, journey_id);

ALTER TABLE ONLY public.booking_passengers
    ADD CONSTRAINT booking_passengers_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id);

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_journey_id_fkey FOREIGN KEY (journey_id) REFERENCES public.train_journeys(id);

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.coaches
    ADD CONSTRAINT coaches_train_id_fkey FOREIGN KEY (train_id) REFERENCES public.trains(id);

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_coach_id_fkey FOREIGN KEY (coach_id) REFERENCES public.coaches(id);

ALTER TABLE ONLY public.train_journeys
    ADD CONSTRAINT train_journeys_train_id_fkey FOREIGN KEY (train_id) REFERENCES public.trains(id);

ALTER TABLE ONLY public.train_stations
    ADD CONSTRAINT train_stations_station_id_fkey FOREIGN KEY (station_id) REFERENCES public.stations(id);

ALTER TABLE ONLY public.train_stations
    ADD CONSTRAINT train_stations_train_id_fkey FOREIGN KEY (train_id) REFERENCES public.trains(id);

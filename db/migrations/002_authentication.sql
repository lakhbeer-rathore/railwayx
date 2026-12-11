ALTER TABLE public.users
    ADD COLUMN role varchar(10) NOT NULL DEFAULT 'USER',
    ADD COLUMN login_enabled boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN')),
    ADD CONSTRAINT users_enabled_password_check CHECK (
        NOT login_enabled OR password_hash ~ '^scrypt-v1:[0-9a-f]{32}:[0-9a-f]{64}$'
    );

-- Fail atomically if a database contains legacy email collisions.
CREATE UNIQUE INDEX uq_users_normalized_email ON public.users (lower(btrim(email)));

CREATE INDEX idx_bookings_user_id_id ON public.bookings (user_id, id DESC);

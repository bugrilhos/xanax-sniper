-- table: public.jw_pins
CREATE TABLE IF NOT EXISTS public.jw_pins (
    player_id integer NOT NULL,
    label text,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT jw_pins_pkey PRIMARY KEY (player_id)
);

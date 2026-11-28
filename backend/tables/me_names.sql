-- table: public.me_names
CREATE TABLE IF NOT EXISTS public.me_names (
    player_id integer NOT NULL,
    name text,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT me_names_pkey PRIMARY KEY (player_id)
);

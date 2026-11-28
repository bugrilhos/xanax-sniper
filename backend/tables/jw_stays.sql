-- table: public.jw_stays
CREATE TABLE IF NOT EXISTS public.jw_stays (
    id bigint DEFAULT nextval('jw_stays_id_seq'::regclass) NOT NULL,
    player_id integer NOT NULL,
    faction_id integer,
    arrived_at timestamp with time zone,
    left_at timestamp with time zone NOT NULL,
    prev_seen timestamp with time zone,
    hosp boolean NOT NULL,
    self_hosp boolean NOT NULL,
    hosp_details text,
    cc text,
    CONSTRAINT jw_stays_pkey PRIMARY KEY (id)
);
CREATE INDEX jw_stays_left ON public.jw_stays USING btree (left_at);
CREATE INDEX jw_stays_player ON public.jw_stays USING btree (player_id, left_at);

-- table: public.me_travel
CREATE TABLE IF NOT EXISTS public.me_travel (
    log_id text NOT NULL,
    ts timestamp with time zone NOT NULL,
    kind text NOT NULL,
    origin integer,
    dest integer,
    CONSTRAINT me_travel_pkey PRIMARY KEY (log_id)
);
CREATE INDEX me_travel_ts ON public.me_travel USING btree (ts);

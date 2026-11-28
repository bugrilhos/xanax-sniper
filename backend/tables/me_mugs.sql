-- table: public.me_mugs
CREATE TABLE IF NOT EXISTS public.me_mugs (
    log_id text NOT NULL,
    ts timestamp with time zone NOT NULL,
    defender integer,
    money bigint DEFAULT 0 NOT NULL,
    anonymous boolean,
    CONSTRAINT me_mugs_pkey PRIMARY KEY (log_id)
);
CREATE INDEX me_mugs_ts ON public.me_mugs USING btree (ts);
CREATE INDEX me_mugs_defender ON public.me_mugs USING btree (defender);

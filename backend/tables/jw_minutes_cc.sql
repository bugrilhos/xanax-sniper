-- table: public.jw_minutes_cc
CREATE TABLE IF NOT EXISTS public.jw_minutes_cc (
    at timestamp with time zone NOT NULL,
    cc text NOT NULL,
    here integer,
    inbound integer,
    leaving integer,
    departures integer,
    arrivals integer,
    CONSTRAINT jw_minutes_cc_pkey PRIMARY KEY (cc, at)
);

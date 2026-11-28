-- table: public.jw_minutes
CREATE TABLE IF NOT EXISTS public.jw_minutes (
    at timestamp with time zone NOT NULL,
    here integer,
    inbound integer,
    leaving integer,
    departures integer,
    arrivals integer,
    hot_polled integer,
    discovered integer,
    calls integer,
    CONSTRAINT jw_minutes_pkey PRIMARY KEY (at)
);

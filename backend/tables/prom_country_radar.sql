-- table: public.prom_country_radar
CREATE TABLE IF NOT EXISTS public.prom_country_radar (
    country_code text NOT NULL,
    country_name text NOT NULL,
    flight_time_mins integer DEFAULT 0,
    sweet_spot_mins integer DEFAULT 114,
    last_emptied_at timestamp with time zone,
    last_dropped_at timestamp with time zone,
    CONSTRAINT prom_country_radar_pkey PRIMARY KEY (country_code)
);

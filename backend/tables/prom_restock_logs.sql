-- table: public.prom_restock_logs
CREATE TABLE IF NOT EXISTS public.prom_restock_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code text,
    item_id integer,
    item_name text,
    restock_amount integer,
    time_since_last_restock interval,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT prom_restock_logs_pkey PRIMARY KEY (id)
);

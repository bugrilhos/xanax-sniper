-- table: public.prom_prediction_logs
CREATE TABLE IF NOT EXISTS public.prom_prediction_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code text NOT NULL,
    item_id integer NOT NULL,
    predicted_time timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT prom_prediction_logs_pkey PRIMARY KEY (id)
);

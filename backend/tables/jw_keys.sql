-- table: public.jw_keys
CREATE TABLE IF NOT EXISTS public.jw_keys (
    id integer DEFAULT nextval('jw_keys_id_seq'::regclass) NOT NULL,
    api_key text NOT NULL,
    owner text NOT NULL,
    calls_per_min integer DEFAULT 30 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    minute_start timestamp with time zone,
    minute_calls integer DEFAULT 0 NOT NULL,
    backoff_until timestamp with time zone,
    total_calls bigint DEFAULT 0 NOT NULL,
    last_error text,
    last_error_at timestamp with time zone,
    cpm_max integer DEFAULT 40 NOT NULL,
    rl_hits integer DEFAULT 0 NOT NULL,
    rl_since timestamp with time zone,
    rl_last timestamp with time zone,
    CONSTRAINT jw_keys_api_key_key UNIQUE (api_key),
    CONSTRAINT jw_keys_pkey PRIMARY KEY (id)
);

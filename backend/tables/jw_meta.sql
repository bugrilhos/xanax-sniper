-- table: public.jw_meta
CREATE TABLE IF NOT EXISTS public.jw_meta (
    k text NOT NULL,
    v text,
    CONSTRAINT jw_meta_pkey PRIMARY KEY (k)
);

-- table: public.jw_companies
CREATE TABLE IF NOT EXISTS public.jw_companies (
    company_id integer NOT NULL,
    type integer,
    rating integer,
    name text,
    checked timestamp with time zone,
    CONSTRAINT jw_companies_pkey PRIMARY KEY (company_id)
);

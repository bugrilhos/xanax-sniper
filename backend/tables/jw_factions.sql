-- table: public.jw_factions
CREATE TABLE IF NOT EXISTS public.jw_factions (
    faction_id integer NOT NULL,
    name text,
    members integer,
    score real DEFAULT 0 NOT NULL,
    last_scanned timestamp with time zone,
    last_japan_at timestamp with time zone,
    score_uni real DEFAULT 0 NOT NULL,
    score_sou real DEFAULT 0 NOT NULL,
    CONSTRAINT jw_factions_pkey PRIMARY KEY (faction_id)
);
CREATE INDEX jw_factions_hot ON public.jw_factions USING btree (score DESC);
CREATE INDEX jw_factions_scan ON public.jw_factions USING btree (last_scanned NULLS FIRST);
CREATE INDEX jw_factions_hot_uni ON public.jw_factions USING btree (score_uni DESC);
CREATE INDEX jw_factions_hot_sou ON public.jw_factions USING btree (score_sou DESC);

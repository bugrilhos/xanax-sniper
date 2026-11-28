-- table: public.jw_transitions
CREATE TABLE IF NOT EXISTS public.jw_transitions (
    id bigint DEFAULT nextval('jw_transitions_id_seq'::regclass) NOT NULL,
    at timestamp with time zone NOT NULL,
    prev_seen timestamp with time zone,
    player_id integer NOT NULL,
    faction_id integer,
    from_loc text,
    to_loc text NOT NULL,
    plane text,
    from_cc text,
    to_cc text,
    CONSTRAINT jw_transitions_pkey PRIMARY KEY (id)
);
CREATE INDEX jw_transitions_at ON public.jw_transitions USING btree (at);
CREATE INDEX jw_transitions_player_at ON public.jw_transitions USING btree (player_id, at);
CREATE INDEX jw_transitions_dep ON public.jw_transitions USING btree (from_cc, at) WHERE ((from_loc = 'here'::text) AND (to_loc = 'returning'::text));
CREATE INDEX jw_transitions_dep2 ON public.jw_transitions USING btree (from_cc, at) INCLUDE (prev_seen, player_id) WHERE ((from_loc = 'here'::text) AND (to_loc = 'returning'::text));
CREATE TRIGGER jw_bz_reset AFTER INSERT ON public.jw_transitions FOR EACH ROW EXECUTE FUNCTION jw_bz_reset_trg();
CREATE TRIGGER jw_learn_leg AFTER INSERT ON public.jw_transitions FOR EACH ROW EXECUTE FUNCTION jw_learn_leg_trg();

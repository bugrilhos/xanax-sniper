-- table: public.prom_stock_history
CREATE TABLE IF NOT EXISTS public.prom_stock_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_code text NOT NULL,
    item_id integer NOT NULL,
    item_name text,
    quantity integer NOT NULL,
    cost bigint,
    next_restock timestamp with time zone,
    prom_update_time bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT prom_stock_history_pkey PRIMARY KEY (id),
    CONSTRAINT prom_stock_history_uniq UNIQUE (country_code, item_id, prom_update_time)
);
CREATE INDEX prom_stock_history_zero_idx ON public.prom_stock_history USING btree (country_code, item_id, created_at) WHERE (quantity = 0);
CREATE INDEX prom_stock_history_cc_item_created ON public.prom_stock_history USING btree (country_code, item_id, created_at DESC);
CREATE INDEX prom_stock_history_item_created ON public.prom_stock_history USING btree (item_id, created_at DESC);
CREATE TRIGGER prom_stock_radar_update AFTER INSERT ON public.prom_stock_history FOR EACH ROW EXECUTE FUNCTION trg_update_radar();

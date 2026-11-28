CREATE OR REPLACE FUNCTION public.me_mug_sync()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; pages int := 0; cur bigint := NULL; bf bigint; done boolean; j jsonb;
BEGIN
    -- 1. newest first, stop at the first page holding something we already have
    LOOP
        SELECT * INTO r FROM me_log_page(cur);
        pages := pages + 1;
        EXIT WHEN r.n <= 0 OR r.fresh < r.n OR pages >= 5;
        cur := r.oldest;
    END LOOP;
    -- 2. backfill older history, 8 pages per run
    done := COALESCE((SELECT v FROM jw_meta WHERE k = 'me_bf_done'), '') = '1';
    IF NOT done THEN
        bf := COALESCE((SELECT v::bigint FROM jw_meta WHERE k = 'me_bf_to'),
                       (SELECT extract(epoch FROM least((SELECT min(ts) FROM me_mugs), (SELECT min(ts) FROM me_travel)))::bigint));
        FOR i IN 1..8 LOOP
            SELECT * INTO r FROM me_log_page(bf);
            IF r.n = 0 OR (r.n > 0 AND r.oldest >= bf AND r.fresh = 0) THEN
                INSERT INTO jw_meta VALUES ('me_bf_done', '1') ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v; EXIT;
            END IF;
            EXIT WHEN r.n < 0;
            bf := r.oldest;
            INSERT INTO jw_meta VALUES ('me_bf_to', bf::text) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
        END LOOP;
    END IF;
    -- 3. lifetime stat (Torn's own counter)
    SELECT content::jsonb INTO j FROM http_get('https://api.torn.com/user/?selections=personalstats&comment=mugstats&key=' || me_key());
    IF j -> 'personalstats' ? 'moneymugged' THEN
        INSERT INTO jw_meta VALUES ('me_moneymugged', j -> 'personalstats' ->> 'moneymugged') ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
    END IF;
    RETURN format('mugs %s, travel %s', (SELECT count(*) FROM me_mugs), (SELECT count(*) FROM me_travel));
END $function$;

-- view: public.me_mugs_loc
CREATE OR REPLACE VIEW public.me_mugs_loc AS
 SELECT log_id,
    ts,
    defender,
    money,
    anonymous,
    (COALESCE(( SELECT t.dest
           FROM me_travel t
          WHERE (t.ts <= m.ts)
          ORDER BY t.ts DESC
         LIMIT 1), 1) <> 1) AS abroad
   FROM me_mugs m;

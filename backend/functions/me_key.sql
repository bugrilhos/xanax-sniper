CREATE OR REPLACE FUNCTION public.me_key()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'cron'
AS $function$
    SELECT substring(command FROM 'key=([A-Za-z0-9]{16})') FROM cron.job WHERE jobname = 'fetch-torn-purchases'
$function$;

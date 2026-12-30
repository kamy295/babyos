BEGIN;

ALTER FUNCTION public.get_baby_events_page(uuid, uuid, bigint, integer, text)
SET search_path = '';

COMMIT;

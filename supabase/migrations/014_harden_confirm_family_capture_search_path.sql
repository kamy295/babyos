BEGIN;

ALTER FUNCTION public.confirm_family_capture(uuid, uuid, text, jsonb)
SET search_path = '';

COMMIT;

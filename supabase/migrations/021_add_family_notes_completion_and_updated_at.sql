BEGIN;

-- Add update timestamp and completion fields to family notes.
-- Backfill updated_at from created_at before enforcing NOT NULL so existing
-- notes do not appear edited immediately after this migration runs.
ALTER TABLE public.family_notes
  ADD COLUMN updated_at TIMESTAMPTZ,
  ADD COLUMN completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN completed_at TIMESTAMPTZ;

UPDATE public.family_notes
SET updated_at = COALESCE(created_at, NOW())
WHERE updated_at IS NULL;

ALTER TABLE public.family_notes
  ALTER COLUMN updated_at SET NOT NULL,
  ALTER COLUMN updated_at SET DEFAULT NOW();

ALTER TABLE public.family_notes
  ADD CONSTRAINT family_notes_completed_at_consistency
  CHECK (
    (completed AND completed_at IS NOT NULL)
    OR (NOT completed AND completed_at IS NULL)
  );

-- Allow authenticated clients to toggle completion alongside the existing
-- UPDATE (content) grant from Migration 019. Keep updated_at and completed_at
-- trigger-managed rather than directly writable by clients.
GRANT UPDATE (completed)
ON TABLE public.family_notes
TO authenticated;

-- Maintain updated_at and completed_at on every UPDATE.
-- PostgreSQL fires BEFORE UPDATE triggers automatically during authorized
-- table updates without requiring clients to hold direct EXECUTE privilege on
-- the trigger function; only pg_catalog.now() (executable by PUBLIC) is called
-- and no other tables are accessed.
CREATE FUNCTION public.set_family_notes_update_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();

  IF NEW.completed IS DISTINCT FROM OLD.completed THEN
    IF NEW.completed THEN
      NEW.completed_at = pg_catalog.now();
    ELSE
      NEW.completed_at = NULL;
    END IF;
  ELSE
    NEW.completed_at = OLD.completed_at;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.set_family_notes_update_metadata()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER family_notes_set_update_metadata
BEFORE UPDATE ON public.family_notes
FOR EACH ROW
EXECUTE FUNCTION public.set_family_notes_update_metadata();

COMMIT;

BEGIN;

-- Remove all client and PUBLIC privileges from the existing application tables.
-- RLS policies will be added separately; authenticated CRUD grants alone do not
-- allow row access while RLS remains enabled without applicable policies.
REVOKE ALL PRIVILEGES ON TABLE
  public.families,
  public.family_members,
  public.babies,
  public.family_notes,
  public.baby_events,
  public.tasks
FROM PUBLIC, anon, authenticated;

-- Restore only the table-level operations required by authenticated clients.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.families,
  public.family_members,
  public.babies,
  public.family_notes,
  public.baby_events,
  public.tasks
TO authenticated;

COMMIT;

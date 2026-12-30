BEGIN;

-- Rebuild client privileges for notes and events with only the operations and
-- columns required by the family-scoped policies below.
REVOKE ALL PRIVILEGES ON TABLE public.family_notes, public.baby_events
FROM PUBLIC, anon, authenticated;

GRANT SELECT, DELETE ON TABLE public.family_notes, public.baby_events
TO authenticated;

GRANT INSERT (family_id, baby_id, content, created_by)
ON TABLE public.family_notes
TO authenticated;

GRANT UPDATE (content)
ON TABLE public.family_notes
TO authenticated;

GRANT INSERT (
  family_id,
  baby_id,
  created_by,
  content,
  category,
  event_date,
  start_time,
  end_time,
  quantity,
  unit,
  duration_minutes,
  media_url
)
ON TABLE public.baby_events
TO authenticated;

GRANT UPDATE (
  content,
  category,
  event_date,
  start_time,
  end_time,
  quantity,
  unit,
  duration_minutes,
  media_url
)
ON TABLE public.baby_events
TO authenticated;

CREATE POLICY family_notes_select_member
ON public.family_notes
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = family_notes.family_id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY family_notes_insert_member
ON public.family_notes
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = family_notes.family_id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY family_notes_update_creator_or_manager
ON public.family_notes
FOR UPDATE
TO authenticated
USING (
  (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = family_notes.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = family_notes.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
)
WITH CHECK (
  (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = family_notes.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = family_notes.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

CREATE POLICY family_notes_delete_creator_or_manager
ON public.family_notes
FOR DELETE
TO authenticated
USING (
  (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = family_notes.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = family_notes.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

CREATE POLICY baby_events_select_member
ON public.baby_events
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = baby_events.family_id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY baby_events_insert_member
ON public.baby_events
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = baby_events.family_id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY baby_events_update_creator_or_manager
ON public.baby_events
FOR UPDATE
TO authenticated
USING (
  (
    created_by = (SELECT auth.uid())
    AND NOT is_tracker_session
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = baby_events.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = baby_events.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
)
WITH CHECK (
  (
    created_by = (SELECT auth.uid())
    AND NOT is_tracker_session
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = baby_events.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = baby_events.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

CREATE POLICY baby_events_delete_creator_or_manager
ON public.baby_events
FOR DELETE
TO authenticated
USING (
  (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.family_members AS fm
      WHERE fm.family_id = baby_events.family_id
        AND fm.user_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = baby_events.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

-- Tracker timestamps and duration are lifecycle-managed by the existing
-- trusted sleep-session service. Ordinary authenticated event edits retain
-- their current date/time/duration behaviour.
CREATE FUNCTION public.guard_authenticated_tracker_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated'
     AND (OLD.is_tracker_session OR NEW.is_tracker_session)
     AND (
       NEW.event_date IS DISTINCT FROM OLD.event_date
       OR NEW.end_date IS DISTINCT FROM OLD.end_date
       OR NEW.start_time IS DISTINCT FROM OLD.start_time
       OR NEW.end_time IS DISTINCT FROM OLD.end_time
       OR NEW.duration_minutes IS DISTINCT FROM OLD.duration_minutes
       OR NEW.is_tracker_session IS DISTINCT FROM OLD.is_tracker_session
     ) THEN
    RAISE EXCEPTION 'Tracker lifecycle fields can only be changed by the trusted sleep-session service';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.guard_authenticated_tracker_lifecycle()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER baby_events_guard_authenticated_tracker_lifecycle
BEFORE UPDATE ON public.baby_events
FOR EACH ROW
EXECUTE FUNCTION public.guard_authenticated_tracker_lifecycle();

COMMIT;

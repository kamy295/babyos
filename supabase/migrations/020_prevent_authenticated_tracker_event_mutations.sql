BEGIN;

DROP POLICY baby_events_update_creator_or_manager
ON public.baby_events;

CREATE POLICY baby_events_update_creator_or_manager
ON public.baby_events
FOR UPDATE
TO authenticated
USING (
  NOT is_tracker_session
  AND (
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
  )
)
WITH CHECK (
  NOT is_tracker_session
  AND (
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
  )
);

DROP POLICY baby_events_delete_creator_or_manager
ON public.baby_events;

CREATE POLICY baby_events_delete_creator_or_manager
ON public.baby_events
FOR DELETE
TO authenticated
USING (
  NOT is_tracker_session
  AND (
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
  )
);

COMMIT;

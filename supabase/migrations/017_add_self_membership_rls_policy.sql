BEGIN;

REVOKE SELECT ON TABLE public.family_members
FROM PUBLIC, anon, authenticated;

REVOKE SELECT (id, family_id, user_id, role, created_at)
ON TABLE public.family_members
FROM PUBLIC, anon, authenticated;

GRANT SELECT (family_id, user_id, role)
ON TABLE public.family_members
TO authenticated;

CREATE POLICY family_members_select_own
ON public.family_members
FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

COMMIT;

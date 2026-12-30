BEGIN;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.families
FROM PUBLIC, anon, authenticated;

REVOKE UPDATE (id, name, timezone, created_at, updated_at)
ON TABLE public.families
FROM PUBLIC, anon, authenticated;

GRANT UPDATE (name, timezone)
ON TABLE public.families
TO authenticated;

REVOKE INSERT, UPDATE ON TABLE public.babies
FROM PUBLIC, anon, authenticated;

REVOKE INSERT (id, family_id, name, date_of_birth, created_at, updated_at),
       UPDATE (id, family_id, name, date_of_birth, created_at, updated_at)
ON TABLE public.babies
FROM PUBLIC, anon, authenticated;

REVOKE DELETE ON TABLE public.babies
FROM PUBLIC, anon;

GRANT INSERT (family_id, name, date_of_birth)
ON TABLE public.babies
TO authenticated;

GRANT UPDATE (name, date_of_birth)
ON TABLE public.babies
TO authenticated;

CREATE POLICY families_select_member
ON public.families
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = families.id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY families_update_owner
ON public.families
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = families.id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role = 'owner'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = families.id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role = 'owner'
  )
);

CREATE POLICY babies_select_member
ON public.babies
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = babies.family_id
      AND fm.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY babies_insert_owner_admin
ON public.babies
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = babies.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

CREATE POLICY babies_update_owner_admin
ON public.babies
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = babies.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = babies.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role IN ('owner', 'admin')
  )
);

CREATE POLICY babies_delete_owner
ON public.babies
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.family_members AS fm
    WHERE fm.family_id = babies.family_id
      AND fm.user_id = (SELECT auth.uid())
      AND fm.role = 'owner'
  )
);

COMMIT;

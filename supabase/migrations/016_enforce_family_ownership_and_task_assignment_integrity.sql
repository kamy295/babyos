BEGIN;

CREATE UNIQUE INDEX idx_family_members_one_owner_per_family
ON public.family_members (family_id)
WHERE role = 'owner';

CREATE INDEX idx_tasks_family_assigned_to
ON public.tasks (family_id, assigned_to);

ALTER TABLE public.family_members
DROP CONSTRAINT family_members_user_id_fkey;

ALTER TABLE public.family_members
ADD CONSTRAINT family_members_user_id_fkey
FOREIGN KEY (user_id)
REFERENCES auth.users (id)
ON UPDATE NO ACTION
ON DELETE RESTRICT;

ALTER TABLE public.tasks
ADD CONSTRAINT tasks_family_assigned_to_fkey
FOREIGN KEY (family_id, assigned_to)
REFERENCES public.family_members (family_id, user_id)
ON UPDATE NO ACTION
ON DELETE SET NULL (assigned_to);

COMMIT;

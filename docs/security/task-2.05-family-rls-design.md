# Task 2.05 — Family-Level Row Level Security Design

**Status:** Final technical design for review; implementation is not included here.
**Scope:** Supabase Auth identity, family membership, PostgreSQL RLS, guarded operations, and security tests.
**Verification boundary:** Repository migrations and code were inspected. Live database state was not inspected.

## 1. Security objective

Every family-scoped operation must be authorized against the caller's current `family_members` row. Supabase Auth identifies the caller; authentication alone does not grant access. Client-selected family and baby IDs are request scope only and must never establish authorization.

Normal family data operations should use a Supabase client carrying a verified user JWT, so PostgreSQL RLS evaluates as that user. Service-role operations bypass RLS and must be limited to explicitly authorized backend operations with their own current-membership and role checks.

## 2. Verified repository baseline

Migrations 001–013 define six application tables. Migration 001 enables RLS on all six; no checked-in migration creates an RLS policy. Migration 013 corrects client table grants but does not add policies. Without an applicable policy, authenticated CRUD grants do not permit row access.

The backend currently creates a single Supabase client from `SUPABASE_SECRET_KEY`. Repositories scope operations using `BABYOS_DEV_FAMILY_ID` and `BABYOS_DEV_BABY_ID`. The inspected Hono routes do not verify user JWTs or look up a caller's family membership. CORS is not authorization. RLS policies alone will not constrain operations made through the current service-role client.

The current `family_members.role` check permits `owner`, `admin`, or `member`; no schema constraint enforces exactly one owner. There is no invitations table or membership-management route. The family roster's display-name source is not represented in the current six-table schema; the approved future roster projection is opaque membership ID, display name, role, and join date.

## 3. Existing table shape and integrity constraints

`NN` means `NOT NULL`. Unless marked NN, a column is nullable.

| Table            | Columns from migrations 001–013                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `families`       | `id uuid NN` primary key, generated UUID; `name text NN`; `timezone text NN DEFAULT 'Asia/Kolkata'`; `created_at timestamptz NN DEFAULT now()`; `updated_at timestamptz NN DEFAULT now()`                                                                                                                                                                                                               |
| `family_members` | `id uuid NN` primary key, generated UUID; `family_id uuid NN`; `user_id uuid NN`; `role text NN DEFAULT 'member'`; `created_at timestamptz NN DEFAULT now()`                                                                                                                                                                                                                                            |
| `babies`         | `id uuid NN` primary key, generated UUID; `family_id uuid NN`; `name text NN`; `date_of_birth date`; `created_at`, `updated_at timestamptz NN DEFAULT now()`                                                                                                                                                                                                                                            |
| `family_notes`   | `id uuid NN` primary key, generated UUID; `family_id`, `baby_id uuid NN`; `content text NN`; `created_by uuid`; `created_at timestamptz NN DEFAULT now()`                                                                                                                                                                                                                                               |
| `baby_events`    | `id uuid NN` primary key, generated UUID; `family_id`, `baby_id uuid NN`; `source_note_id uuid`; `content`, `category text NN`; `event_date`, `end_date date`; `start_time`, `end_time time`; `quantity numeric`; `unit text`; `duration_minutes integer`; `created_by uuid`; `recorded_at`, `created_at timestamptz NN DEFAULT now()`; `is_tracker_session boolean NN DEFAULT false`; `media_url text` |
| `tasks`          | `id uuid NN` primary key, generated UUID; `family_id uuid NN`; `baby_id uuid`; `title text NN`; `due_date date`; `completed boolean NN DEFAULT false`; `completed_at timestamptz`; `created_by`, `assigned_to uuid`; `created_at`, `updated_at timestamptz NN DEFAULT now()`; `legacy_id text`                                                                                                          |

Other checks and unique constraints:

- `family_members.role` is limited to `owner`, `admin`, `member`; `(family_id, user_id)` is unique.
- `baby_events.category` is limited to `Sleep`, `Feeding`, `Activity`, `Health`, `Milestone`, `General`.
- `baby_events.duration_minutes` is nullable or nonnegative.
- Unique keys exist on `babies(family_id, id)` and `family_notes(family_id, baby_id, id)` to support composite references.
- `tasks(family_id, legacy_id)` is unique; nullable legacy IDs remain allowed.

Foreign keys in the final migration state:

- `family_members.family_id → families.id` and `babies.family_id → families.id`, `ON DELETE CASCADE`.
- `family_members.user_id → auth.users.id`, `ON DELETE CASCADE`.
- `family_notes.family_id → families.id`, cascade; `(family_id, baby_id) → babies(family_id, id)`, cascade; `created_by → auth.users.id`, set null.
- `baby_events.family_id → families.id`, cascade; `(family_id, baby_id) → babies(family_id, id)`, cascade; `(family_id, baby_id, source_note_id) → family_notes(family_id, baby_id, id)`, set only `source_note_id` null; `created_by → auth.users.id`, set null.
- `tasks.family_id → families.id`, cascade; `(family_id, baby_id) → babies(family_id, id)`, set only `baby_id` null; `created_by` and `assigned_to → auth.users.id`, set null.

The composite family/baby foreign keys prevent cross-family baby references. The task assignee FK does **not** prove that `assigned_to` is a member of the task's family. Add a composite FK `(family_id, assigned_to) → family_members(family_id, user_id)` or an equivalent guarded database check. The existing `family_members.user_id ON DELETE CASCADE` can remove an owner membership when an Auth account is deleted; replace this lifecycle with deletion protection (for example, a restrictive FK plus a guarded account-deletion flow).

Indexes include membership by `user_id`; babies by `family_id`; notes by `(family_id, created_at DESC)`; events by `(family_id, event_date DESC)`, `(baby_id, category)`, and `source_note_id`; tasks by `(family_id, due_date)` and `(family_id, created_at DESC, id DESC)`. A final partial unique index enforces one open tracker sleep session per baby. Live presence and validity still need verification.

## 4. Roles and permissions

- **Owner:** full family control, including family settings/deletion, admin-level privileges, and ownership transfer. The owner cannot leave or delete their Auth account while still owning the family.
- **Admin:** manage family data and ordinary members/invitations. Admins cannot alter owners or admins, grant admin/owner privileges, transfer ownership, or delete the family.
- **Member:** view family data and contribute; edit/delete their own event logs and manage their own tasks. An assignee may change task completion only through the restricted completion RPC.

“Own” records are those whose server-assigned `created_by` is the authenticated user. For tasks, an assignee is not thereby granted unrestricted update or delete rights.

## 5. Table-by-table RLS operation matrix

| Table            | SELECT                                                                                                                                                                       | INSERT                                                                                                        | UPDATE                                                                                                                   | DELETE                                                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `families`       | Owner, admin, member of that family.                                                                                                                                         | No direct client insert. A guarded RPC creates the family and its initial owner atomically.                   | Owner only; keep family identity immutable.                                                                              | Owner only through guarded transactional operation.                                                                                                       |
| `family_members` | Restricted roster for current members only: opaque `membership_id`, `display_name`, `role`, and `joined_at`. Do not expose Auth user ID, email, phone, or invitation tokens. | Guarded membership RPC: owner/admin can invite ordinary members; only owner can grant admin-level privileges. | Guarded RPC: admin may manage ordinary-member rows only; owner may manage admin/member rows. Owner transfer is separate. | Guarded RPC: admin may remove ordinary members; owner may remove non-owners. Non-owner self-leave is allowed. Owner must transfer or delete family first. |
| `babies`         | Owner, admin, member.                                                                                                                                                        | Owner/admin; member denied.                                                                                   | Owner/admin; member denied.                                                                                              | Owner only; admin/member denied because deletion may cascade into associated family records.                                                              |
| `family_notes`   | Owner, admin, member.                                                                                                                                                        | Current member, with `created_by = auth.uid()`.                                                               | Owner/admin any; member own rows only.                                                                                   | Owner/admin any; member own rows only.                                                                                                                    |
| `baby_events`    | Owner, admin, member.                                                                                                                                                        | Current member, with `created_by = auth.uid()`.                                                               | Owner/admin any; member own rows only. Tracker lifecycle fields require guarded controls.                                | Owner/admin any; member own rows only. Tracker deletion follows the same ownership rule.                                                                  |
| `tasks`          | Owner, admin, member.                                                                                                                                                        | Current member, with `created_by = auth.uid()` and same-family baby/assignee validation.                      | Owner/admin all fields. Member manages own task fields; assignees can change completion only through RPC.                | Owner/admin any; member own tasks only. Unassigned tasks are not claimable by other members.                                                              |

For every update policy, pair `USING` (authorization of the existing row) with `WITH CHECK` (authorization of the resulting row). A membership check on `family_id` alone does not make `family_id` immutable for a user who belongs to two families. Protect family identity and creator attribution with a trigger or ensure such updates are only possible through functions that reject changes.

The roster response should alias the opaque `family_members.id` as `membership_id` and `created_at` as `joined_at`. It must not return `user_id` or fields from `auth.users`. The schema has no profile-backed display name today; a future profile source keyed to the Auth user is required. A narrow roster RPC/view should return only the four approved fields. Management RPCs should accept `membership_id`, not Auth user ID or email.

## 6. Family creation, membership, and ownership lifecycle

Family creation must run in one transaction: derive the owner from `auth.uid()`, insert the family, then insert exactly one initial owner membership. Do not accept an owner user ID as authorization input.

Use guarded RPCs for invitations, acceptance, revocation, role changes, membership removal, self-leave, ownership transfer, and family deletion. Each RPC must check the current database role for the caller and the target row; JWT role claims must not replace the live membership check. Admin functions must restrict target rows to `role = 'member'`; only owners may manage admin rows. Do not let an owner directly demote/delete the current owner row.

Enforce exactly one owner with a partial unique index on `family_members(family_id) WHERE role = 'owner'` (at most one) plus transaction logic guaranteeing at least one. Ownership transfer must run in one transaction and start with `SELECT ... FOR UPDATE` on the family row. After locking, recheck the caller's owner membership and the successor's active membership. Demote the current owner to `admin` first, then promote the successor to `owner`. This order is required by the immediate partial unique index: promoting first would temporarily create two owner rows and fail uniqueness. The intermediate zero-owner state is uncommitted; if promotion fails, the transaction must roll back so the prior owner remains. The family-row lock serializes concurrent transfer attempts. Family deletion is owner-only. Non-owners may leave.

Account deletion begins immediately after the user's final confirmation; there is no grace period. Before deleting the Auth account, a controlled, retryable workflow must require the owner to transfer ownership of every owned family or delete each family. Non-owner memberships must be removed or otherwise resolved, and pending invitations issued by or addressed to the account must be resolved according to the approved invitation rules. Preserve shared family data: do not cascade-delete other members' notes, events, babies, or tasks as a side effect of account deletion. Handle `created_by` and `assigned_to` references deliberately; existing foreign keys set these references to `NULL`, preserving records while clearing attribution or assignment. Do not proceed to Auth account deletion until each prerequisite succeeds. Make each step idempotent and record enough progress to safely retry after a partial failure; if a step fails, keep the Auth account and shared data intact until the workflow resumes successfully. The current `family_members.user_id ON DELETE CASCADE` must be replaced or guarded so Auth deletion cannot bypass this lifecycle.

The approved invitation architecture is email-bound invitations with a seven-day expiry, verified matching recipient email, and explicit acceptance. Owners and admins may invite ordinary members; only owners may grant admin-level privileges. Admins cannot change or remove admins or owners. The current schema has no invitation table and `family_members.user_id` requires an existing `auth.users` row. The invitation storage, token lifecycle, and delivery/acceptance implementation remain unspecified; do not infer them from the current schema or add them as part of this design update.

## 7. RLS helper architecture

Policies that query RLS-protected `family_members` from another membership policy can recurse. Use a narrowly scoped helper conceptually named `private.current_family_role(family_id)` that:

1. Reads `auth.uid()` internally and returns only that caller’s role for that family, or `NULL`.
2. Is `STABLE`, uses a fixed `search_path` (prefer `pg_catalog` only), fully qualifies `public.family_members` and `auth.uid()`, and contains no dynamic SQL.
3. Uses `SECURITY DEFINER` only for the membership lookup that must bypass recursive RLS. A proposed dedicated owner would be `NOLOGIN`, `NOSUPERUSER`, and have only `SELECT` on `family_members` plus the `BYPASSRLS` role attribute; it must not be a member of any API role, and no client role may be granted membership in it.
4. Revokes execution from `PUBLIC` and `anon`, grants only required execution/schema usage to `authenticated`, and lives outside PostgREST-exposed schemas where practical.

The helper is an authorization fact lookup, not an authorization grant: each calling policy/function must still apply its role rule. Keep functions that mutate memberships separate and explicitly validate actor, old role, target role, and lifecycle invariants.

### Provisioning feasibility and fallback

The repository config targets PostgreSQL 17, but this project’s live/local privilege setup was not available for testing. In stock PostgreSQL 17, creating roles requires `CREATEROLE` or superuser authority, while assigning `BYPASSRLS` is a superuser-only role attribute; `CREATEROLE` alone is not sufficient ([PostgreSQL 17 role attributes](https://www.postgresql.org/docs/17/role-attributes.html)). Supabase documentation describes its managed `postgres` role as able to create roles and bypass RLS and documents custom roles with `BYPASSRLS`, but also says managed `postgres` is not a superuser ([Supabase Postgres roles](https://supabase.com/docs/guides/database/postgres/roles), [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)). This is Supabase-specific administrative behavior and does not prove that this project’s migration runner can provision the proposed role. Before relying on it, verify on the target disposable Supabase stack that the migration identity can create a `NOLOGIN BYPASSRLS` role, grant it only `SELECT` on `family_members`, assign function ownership, and that the resulting role has `rolbypassrls = true` and no login or API-role membership. Do not test this by changing hosted database state.

The function owner also needs `USAGE` on schemas containing referenced objects, `SELECT` on `public.family_members`, permission to execute `auth.uid()`, and `CREATE` on the private function schema (or equivalent ownership authority to own the function there). Callers need only the helper schema `USAGE` and helper `EXECUTE` needed by policies. Keep `search_path` fixed (prefer `SET search_path = ''`), fully qualify every object, use no dynamic SQL, revoke execute from `PUBLIC`/`anon`, and grant execute only to `authenticated` where required. These protections are mandatory regardless of owner choice.

If a narrowly scoped BYPASSRLS role cannot be provisioned, do not assume `NOLOGIN` itself grants that capability. A supported non-definer alternative for ordinary family-data policies is a simple `family_members` SELECT policy exposing only the caller’s own membership row (`user_id = auth.uid()`), with other-table policies checking that row using an inline `EXISTS` or a `SECURITY INVOKER` helper. Because the membership table policy does not query itself, this avoids recursion. It does not provide a full roster. For roster access, one supported fallback is a narrowly written `SECURITY DEFINER` roster RPC owned by Supabase’s managed `postgres` role, which Supabase documents as able to bypass RLS. This fallback carries a broader function-owner privilege than the dedicated role: use it only after explicit review, verify it on a disposable stack, and keep the body read-only, bound to `auth.uid()` membership, limited to the approved projection, fixed-search-path, fully qualified, non-dynamic, and executable only by `authenticated`. If these safeguards cannot be met, defer roster retrieval rather than grant broad access. The helper and roster function must remain narrowly scoped and their caller grants restricted.

## 8. Privileged RPC boundaries and transactions

Required guarded operations are family creation, ownership transfer, family deletion, invitation lifecycle, membership changes, task completion, and restricted roster retrieval. Derive the actor from `auth.uid()`, derive child family scope from protected records where possible, and recheck current membership/role in the same transaction.

`set_task_completion` must derive the task’s family from the task row, require current membership, require the assignee or an appropriate manager, alter only `completed` and `completed_at`, and use server `now()`/`NULL` consistently. Direct PostgREST UPDATE by an assignee must not alter title, due date, assignment, family, creator, or any other field.

Keep functions `SECURITY INVOKER` when user-scoped RLS is the desired guard. For an operation requiring `SECURITY DEFINER`, fix `search_path`, qualify all objects, revoke broad execute grants, use a least-privileged owner, validate all inputs, and perform explicit membership/role checks because the function owner may bypass RLS.

Existing `confirm_family_capture` and `get_baby_events_page` are `SECURITY INVOKER` (the former by default) and currently granted to `service_role`, not authenticated. Their grants and bodies must be reviewed when changing callers; do not simply grant authenticated access without verifying their RLS behavior and actor attribution.

## 9. Quick Capture and AI boundaries

Quick Capture review drafts currently live in React/browser memory and are not database-persisted. Keep them private to the local creator for v1; do not expose them through family APIs. On confirmation, derive `created_by` from the authenticated approving user, never from the request or LLM output.

Confirmation needs a client-generated idempotency key bound to authenticated user/family with a unique database boundary. Store/return the original result on retry in the same transaction so a network retry cannot create another note/event batch. Validate current membership and that the selected baby belongs to the authorized family. Existing `confirm_family_capture` has no idempotency key and omits `created_by`.

AI family-data reads must use a verified JWT user-scoped client and RLS. Fetch notes, events, and tasks for the authorized active family on the server. The current `/api/ask` reads notes/events through the fixed service-role development context and accepts tasks in the request body; do not treat those request-body tasks or any prompt-supplied family/baby IDs as authorized facts. Avoid cross-user/family cached records after membership changes.

## 10. Data integrity and abuse cases

| Risk                                 | Required control                                                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Client supplies another family ID    | Membership helper/policy checks current `family_members` row for `auth.uid()`; IDs are filters only.                                         |
| Change `family_id` to another family | Immutable-family trigger or guarded update operation; `WITH CHECK` alone still permits a move between two families of the same user.         |
| Spoof/change `created_by`            | Set on insert from `auth.uid()`; prevent updates. Current creator FKs only prove an Auth account exists.                                     |
| Cross-family `baby_id`               | Existing composite FKs for notes/events/tasks help; verify live presence. Include negative RLS tests.                                        |
| Assign task to another family’s user | Add composite `(family_id, assigned_to)` membership FK or transactional membership check.                                                    |
| Elevate/change membership role       | No direct member writes; guarded RPC checks current actor role and target’s old/new role. Only owner changes admin privilege.                |
| Forge tracker session flags/times    | Restrict tracker lifecycle fields to guarded operations; do not rely on broad event UPDATE.                                                  |
| Auth deletion removes the last owner | Replace membership `ON DELETE CASCADE` behavior with a guarded deletion lifecycle/restrictive relationship; transfer or delete family first. |
| Service role bypasses RLS            | User-scoped JWT client for ordinary operations; authenticate and explicitly authorize every retained service-role operation.                 |

## 11. Security test matrix

Use a disposable local Supabase database, two families, and at least two users per family. Exercise RLS through real authenticated JWT/PostgREST requests as well as direct RPC calls.

- **Isolation:** member can read/write own family according to matrix; every read/write against another family is denied or returns no rows. Test forged family IDs and event/task IDs.
- **Roles:** positive owner/admin/member cases for each table; negative admin attempts to edit/remove owner or admin, promote ordinary member to admin, transfer ownership, or delete family; member membership writes denied.
- **Membership lifecycle:** owner create/transfer/delete; exactly-one-owner invariant under concurrent transfer; admin ordinary-member invite/remove; non-owner leave; owner leave/account deletion blocked until transfer/delete; membership removal/demotion takes effect on the next request.
- **Roster:** only current family; exactly opaque membership ID, display name, role, and join date; no email, phone, invitation token, Auth user ID, or unrestricted member-table projection.
- **Integrity:** cross-family baby injection, changed family/creator, outside-family assignee, and reassignment attempts rejected.
- **Tasks:** owner/admin manage family tasks; member own-task behavior; assignee cannot directly update other task columns; completion RPC authorization, field restriction, timestamp set/clear, non-assignee denial, and unassigned task cannot be claimed.
- **Quick Capture:** creator attribution, family/baby scope, 1–20 event atomicity, retry idempotency, forged creator rejection, and unapproved browser-memory draft boundary.
- **AI:** user-scoped notes/events/tasks only, cross-family prompt/body IDs ignored or rejected, membership revocation observed, and no cross-family cached records.
- **Helper/RPC:** recursion behavior, helper function owner/ACL/search path, `PUBLIC`/`anon` execute denial, expected authenticated execution, and current membership lookup under real JWTs.

## 12. Migration and rollout strategy

Do not edit historical migrations. Before implementation, inspect live migration history and catalog state; validate existing data for orphan/cross-family references, owner count per family, and outside-family task assignments. Resolve data violations before adding constraints.

Use new ordered migrations: first add/validate missing integrity constraints and owner/index prerequisites; then add the private helper and guarded functions with explicit ACLs; then add policies and reviewed grants. Coordinate the policy rollout with JWT verification and user-scoped repository clients so normal calls do not unexpectedly fail. Keep service-role paths explicit and tested. Disable/review automatic future-table exposure in local and hosted configuration; future tables need explicit privilege and RLS review. Test the full chain on disposable Supabase before any hosted migration.

## 13. Current gaps and verification limits

Repository gaps: no RLS policies; no Hono JWT verification/user-scoped Supabase client; fixed development family/baby scope; service-role-backed normal routes; no membership/invitation APIs; no owner invariant; no task-assignment membership relationship; no restricted completion RPC; incomplete `created_by` attribution; no Quick Capture idempotency; and AI reads not tied to verified user scope.

Live database facts remain outstanding: applied migration history, actual columns/constraints/indexes, effective grants and role inheritance, policy definitions, function owners/ACLs, and schema/default privileges. Docker exists but its daemon API access was denied; WSL access was denied. No hosted database was queried. Do not treat repository migration state as proof of live state.

## 14. Unresolved decisions

- Define the future profile-backed source for roster display names. The projection (`membership_id`, `display_name`, `role`, `joined_at`) is approved.
- Invitation authority, email binding, seven-day expiry, verified matching recipient email, explicit acceptance, and owner-only admin-level privileges are approved; invitation storage, token lifecycle, and delivery implementation remain open.
- Define any exceptions for service-role operations and how current membership is checked for each.
- Verify live policies, role inheritance, ACLs, and existing data before implementation.

**Completion state:** The proposed role matrix, helper boundary, privileged operations, data-integrity controls, AI/Quick Capture boundaries, and test matrix are documented. Implementation and live-database verification are still outstanding.

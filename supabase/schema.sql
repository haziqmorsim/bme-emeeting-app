-- =============================================================================
-- BME Management Meeting System — Supabase schema
-- Run once in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Safe to re-run: tables use IF NOT EXISTS, functions/policies are replaced.
--
-- Security model (mirrors the v5.8 single-file app, enforced in the database):
--   • People sign in with Supabase Auth (email + password). Their auth account
--     is linked to a People Master record with the same email.
--   • System Admin (people.access = 'Admin') manages people and meeting functions.
--   • A meeting function's data (meetings, minutes, actions, attachments, bin)
--     is visible ONLY to its members (Private & Confidential).
--   • Secretary of a function types/structures the minutes.
--   • A named PIC / delegate can update status, comment, attach and delegate
--     on their own points only (enforced by RLS + guard triggers).
-- =============================================================================

-- gen_random_uuid() is built into Postgres 13+ (Supabase runs 15+).

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table if not exists public.people (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique references auth.users(id) on delete set null,
  name        text not null check (length(trim(name)) > 0),
  initial     text not null default '',
  email       text,
  access      text not null default 'User' check (access in ('Admin', 'User')),
  color       text not null default '#6b7c93' check (color ~* '^#[0-9a-f]{6}$'),
  auto_added  boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index if not exists people_email_unique
  on public.people (lower(email)) where email is not null and email <> '';

create table if not exists public.meeting_functions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  created_at  timestamptz not null default now()
);
create unique index if not exists meeting_functions_name_unique
  on public.meeting_functions (lower(name));

create table if not exists public.function_members (
  function_id uuid not null references public.meeting_functions(id) on delete cascade,
  person_id   uuid not null references public.people(id) on delete cascade,
  role        text not null default 'Member' check (role in ('Secretary', 'Member')),
  created_at  timestamptz not null default now(),
  primary key (function_id, person_id)
);
create index if not exists function_members_person_idx on public.function_members (person_id);

create table if not exists public.meetings (
  id            uuid primary key default gen_random_uuid(),
  function_id   uuid not null references public.meeting_functions(id) on delete restrict,
  title         text not null check (length(trim(title)) > 0),
  meeting_date  date not null default current_date,
  chair_id      uuid references public.people(id) on delete set null,
  agenda        text not null default '',
  minutes_html  text not null default '',
  status        text not null default 'Draft' check (status in ('Draft', 'Under Review', 'Approved')),
  created_by    uuid references public.people(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists meetings_function_idx on public.meetings (function_id);

create table if not exists public.minute_rows (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.meetings(id) on delete cascade,
  parent_id     uuid references public.minute_rows(id) on delete cascade,
  position      integer not null default 0,
  kind          text not null default 'main' check (kind in ('section', 'main', 'sub')),
  title         text not null default '',
  content       text not null default '',
  type          text not null default 'Info'
                check (type in ('Info', 'Update', 'Action', 'Decision', 'Action - Closed')),
  status        text not null default 'N/A'
                check (status in ('Not Started', 'In Progress', 'Pending Verification', 'Completed', 'On Hold', 'N/A')),
  owner_ids     uuid[] not null default '{}',
  delegate_ids  uuid[] not null default '{}',
  pic           text not null default '',
  emails        text not null default '',
  due_date      date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists minute_rows_meeting_idx on public.minute_rows (meeting_id, position);

create table if not exists public.row_updates (
  id          uuid primary key default gen_random_uuid(),
  row_id      uuid not null references public.minute_rows(id) on delete cascade,
  by_person   uuid references public.people(id) on delete set null,
  kind        text not null check (kind in ('Comment', 'Status', 'Delegation')),
  to_person   uuid references public.people(id) on delete set null,
  content     text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists row_updates_row_idx on public.row_updates (row_id);

create table if not exists public.attachments (
  id            uuid primary key default gen_random_uuid(),
  row_id        uuid not null references public.minute_rows(id) on delete cascade,
  function_id   uuid not null references public.meeting_functions(id) on delete cascade,
  name          text not null,
  mime_type     text not null default 'application/octet-stream',
  size_bytes    bigint not null default 0,
  storage_path  text not null unique,
  uploaded_by   uuid references public.people(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists attachments_row_idx on public.attachments (row_id);

create table if not exists public.actions (
  id             uuid primary key default gen_random_uuid(),
  function_id    uuid not null references public.meeting_functions(id) on delete cascade,
  meeting_id     uuid references public.meetings(id) on delete set null,
  minute_row_id  uuid unique,   -- link to the minutes row it was synced from (no FK: rows can go to the bin)
  title          text not null check (length(trim(title)) > 0),
  details        text not null default '',
  unit           text not null default '',
  owner_ids      uuid[] not null default '{}',
  due_date       date,
  status         text not null default 'Not Started'
                 check (status in ('Not Started', 'In Progress', 'Pending Verification', 'Completed', 'On Hold', 'N/A')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists actions_function_idx on public.actions (function_id);

create table if not exists public.action_comments (
  id          uuid primary key default gen_random_uuid(),
  action_id   uuid not null references public.actions(id) on delete cascade,
  author_id   uuid references public.people(id) on delete set null,
  content     text not null check (length(trim(content)) > 0),
  created_at  timestamptz not null default now()
);
create index if not exists action_comments_action_idx on public.action_comments (action_id);

create table if not exists public.recycle_bin (
  id             uuid primary key default gen_random_uuid(),
  function_id    uuid references public.meeting_functions(id) on delete cascade,  -- null for people
  item_type      text not null check (item_type in ('point', 'meeting', 'action', 'person')),
  label          text not null default '',
  meeting_id     uuid,
  meeting_title  text not null default '',
  nested_count   integer not null default 1,
  payload        jsonb not null,
  deleted_by     uuid references public.people(id) on delete set null,
  deleted_at     timestamptz not null default now()
);
create index if not exists recycle_bin_function_idx on public.recycle_bin (function_id, deleted_at desc);

create table if not exists public.audit_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor_id  uuid references public.people(id) on delete set null,
  kind      text not null,
  record    text not null default '',
  detail    text not null default ''
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

-- -----------------------------------------------------------------------------
-- 2. Helper functions (SECURITY DEFINER so they can be used inside RLS policies
--    without recursion). They only ever answer questions about the caller.
-- -----------------------------------------------------------------------------

create or replace function public.current_person_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.people where user_id = auth.uid() limit 1
$$;

create or replace function public.is_system_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.people where user_id = auth.uid() and access = 'Admin')
$$;

create or replace function public.is_function_member(fid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.function_members fm
    join public.people p on p.id = fm.person_id
    where p.user_id = auth.uid() and fm.function_id = fid
  )
$$;

create or replace function public.is_function_secretary(fid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.function_members fm
    join public.people p on p.id = fm.person_id
    where p.user_id = auth.uid() and fm.function_id = fid and fm.role = 'Secretary'
  )
$$;

create or replace function public.is_any_secretary()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.function_members fm
    join public.people p on p.id = fm.person_id
    where p.user_id = auth.uid() and fm.role = 'Secretary'
  )
$$;

create or replace function public.meeting_function_id(mid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select function_id from public.meetings where id = mid
$$;

create or replace function public.row_function_id(rid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select m.function_id from public.minute_rows r join public.meetings m on m.id = r.meeting_id where r.id = rid
$$;

create or replace function public.action_function_id(aid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select function_id from public.actions where id = aid
$$;

create or replace function public.is_row_assignee(rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.minute_rows r
    where r.id = rid and public.current_person_id() = any (r.owner_ids || r.delegate_ids)
  )
$$;

create or replace function public.is_action_owner(aid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.actions a where a.id = aid and public.current_person_id() = any (a.owner_ids)
  )
$$;

-- -----------------------------------------------------------------------------
-- 3. RPCs called by the app
-- -----------------------------------------------------------------------------

-- Links the signed-in auth user to the People Master record with the same email.
create or replace function public.claim_person()
returns public.people language plpgsql security definer set search_path = public as $$
declare
  me public.people;
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then return null; end if;
  select * into me from public.people where user_id = auth.uid();
  if found then return me; end if;
  if my_email = '' then return null; end if;
  update public.people set user_id = auth.uid(), auto_added = false
   where user_id is null and lower(email) = my_email
   returning * into me;
  return me;
end $$;

-- True only while the People Master is empty (first-run setup screen).
create or replace function public.system_needs_setup()
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.people)
$$;

-- First-run: makes the signed-in user the first System Admin and Secretary of
-- the first meeting function. Refuses once anyone exists.
create or replace function public.bootstrap_system_admin(p_name text, p_initial text, p_function_name text)
returns public.people language plpgsql security definer set search_path = public as $$
declare
  me public.people;
  fid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  lock table public.people in exclusive mode;
  if exists (select 1 from public.people) then
    raise exception 'The system has already been set up.';
  end if;
  insert into public.people (user_id, name, initial, email, access, color)
  values (auth.uid(), trim(p_name), upper(coalesce(nullif(trim(p_initial), ''), left(trim(p_name), 3))),
          auth.jwt() ->> 'email', 'Admin', '#2f6fd6')
  returning * into me;
  insert into public.meeting_functions (name)
  values (coalesce(nullif(trim(p_function_name), ''), 'Management Meeting'))
  returning id into fid;
  insert into public.function_members (function_id, person_id, role) values (fid, me.id, 'Secretary');
  insert into public.audit_log (actor_id, kind, record, detail) values (me.id, 'System initialised', me.id::text, me.name);
  return me;
end $$;

-- Per-function counts for the System Admin's Meeting Functions page
-- (counts only — never content of functions the admin is not a member of).
create or replace function public.function_stats()
returns table (function_id uuid, members integer, meetings integer, actions integer, bin_items integer)
language sql stable security definer set search_path = public as $$
  select f.id,
         (select count(*)::int from public.function_members m where m.function_id = f.id),
         (select count(*)::int from public.meetings m where m.function_id = f.id),
         (select count(*)::int from public.actions a where a.function_id = f.id),
         (select count(*)::int from public.recycle_bin b where b.function_id = f.id)
  from public.meeting_functions f
  where public.is_system_admin()
$$;

-- Whether a person is still named on any minutes row or action (any function).
create or replace function public.person_is_assigned(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_system_admin() and (
    exists (select 1 from public.minute_rows r where pid = any (r.owner_ids || r.delegate_ids))
    or exists (select 1 from public.actions a where pid = any (a.owner_ids))
    or exists (select 1 from public.meetings m where m.chair_id = pid)
  )
$$;

-- -----------------------------------------------------------------------------
-- 4. Triggers: updated_at + guards for non-secretary edits
-- -----------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists meetings_touch on public.meetings;
create trigger meetings_touch before update on public.meetings
  for each row execute function public.touch_updated_at();
drop trigger if exists minute_rows_touch on public.minute_rows;
create trigger minute_rows_touch before update on public.minute_rows
  for each row execute function public.touch_updated_at();
drop trigger if exists actions_touch on public.actions;
create trigger actions_touch before update on public.actions
  for each row execute function public.touch_updated_at();

-- A PIC/delegate (non-secretary) may only change status, delegates and emails on a minutes row.
create or replace function public.guard_minute_row_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_function_secretary(public.meeting_function_id(old.meeting_id)) then
    return new;
  end if;
  if (new.meeting_id, new.parent_id, new.position, new.kind, new.title, new.content, new.type,
      new.owner_ids, new.pic, new.due_date)
     is distinct from
     (old.meeting_id, old.parent_id, old.position, old.kind, old.title, old.content, old.type,
      old.owner_ids, old.pic, old.due_date) then
    raise exception 'Only the Secretary can change the minutes. PICs may update status and delegate.';
  end if;
  return new;
end $$;
drop trigger if exists minute_rows_guard on public.minute_rows;
create trigger minute_rows_guard before update on public.minute_rows
  for each row execute function public.guard_minute_row_update();

-- An action owner (non-secretary) may only change status and owners (delegation).
create or replace function public.guard_action_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_function_secretary(old.function_id) then
    return new;
  end if;
  if (new.function_id, new.meeting_id, new.minute_row_id, new.title, new.details, new.unit, new.due_date)
     is distinct from
     (old.function_id, old.meeting_id, old.minute_row_id, old.title, old.details, old.unit, old.due_date) then
    raise exception 'Only the Secretary can change this. Named owners may update the status of their own actions.';
  end if;
  return new;
end $$;
drop trigger if exists actions_guard on public.actions;
create trigger actions_guard before update on public.actions
  for each row execute function public.guard_action_update();

-- -----------------------------------------------------------------------------
-- 5. Row Level Security
-- -----------------------------------------------------------------------------

alter table public.people            enable row level security;
alter table public.meeting_functions enable row level security;
alter table public.function_members  enable row level security;
alter table public.meetings          enable row level security;
alter table public.minute_rows       enable row level security;
alter table public.row_updates       enable row level security;
alter table public.attachments       enable row level security;
alter table public.actions           enable row level security;
alter table public.action_comments   enable row level security;
alter table public.recycle_bin       enable row level security;
alter table public.audit_log         enable row level security;

-- people --------------------------------------------------------------------
drop policy if exists people_select on public.people;
create policy people_select on public.people for select to authenticated
  using (public.current_person_id() is not null);
drop policy if exists people_insert on public.people;
create policy people_insert on public.people for insert to authenticated
  with check (public.is_system_admin() or (public.is_any_secretary() and access = 'User' and user_id is null));
drop policy if exists people_update on public.people;
create policy people_update on public.people for update to authenticated
  using (public.is_system_admin()) with check (public.is_system_admin());
drop policy if exists people_delete on public.people;
create policy people_delete on public.people for delete to authenticated
  using (public.is_system_admin());

-- meeting_functions --------------------------------------------------------------
drop policy if exists functions_select on public.meeting_functions;
create policy functions_select on public.meeting_functions for select to authenticated
  using (public.is_system_admin() or public.is_function_member(id));
drop policy if exists functions_write on public.meeting_functions;
create policy functions_write on public.meeting_functions for all to authenticated
  using (public.is_system_admin()) with check (public.is_system_admin());

-- function_members -----------------------------------------------------------------
drop policy if exists members_select on public.function_members;
create policy members_select on public.function_members for select to authenticated
  using (public.is_system_admin() or public.is_function_member(function_id));
drop policy if exists members_insert on public.function_members;
create policy members_insert on public.function_members for insert to authenticated
  with check (public.is_system_admin() or (public.is_function_secretary(function_id) and role = 'Member'));
drop policy if exists members_update on public.function_members;
create policy members_update on public.function_members for update to authenticated
  using (public.is_system_admin()) with check (public.is_system_admin());
drop policy if exists members_delete on public.function_members;
create policy members_delete on public.function_members for delete to authenticated
  using (public.is_system_admin());

-- meetings -------------------------------------------------------------------------
drop policy if exists meetings_select on public.meetings;
create policy meetings_select on public.meetings for select to authenticated
  using (public.is_function_member(function_id));
drop policy if exists meetings_insert on public.meetings;
create policy meetings_insert on public.meetings for insert to authenticated
  with check (public.is_function_secretary(function_id));
drop policy if exists meetings_update on public.meetings;
create policy meetings_update on public.meetings for update to authenticated
  using (public.is_function_secretary(function_id)) with check (public.is_function_secretary(function_id));
drop policy if exists meetings_delete on public.meetings;
create policy meetings_delete on public.meetings for delete to authenticated
  using (public.is_function_secretary(function_id));

-- minute_rows ------------------------------------------------------------------------
drop policy if exists rows_select on public.minute_rows;
create policy rows_select on public.minute_rows for select to authenticated
  using (public.is_function_member(public.meeting_function_id(meeting_id)));
drop policy if exists rows_insert on public.minute_rows;
create policy rows_insert on public.minute_rows for insert to authenticated
  with check (public.is_function_secretary(public.meeting_function_id(meeting_id)));
drop policy if exists rows_update on public.minute_rows;
create policy rows_update on public.minute_rows for update to authenticated
  using (public.is_function_secretary(public.meeting_function_id(meeting_id))
         or public.current_person_id() = any (owner_ids || delegate_ids))
  with check (public.is_function_secretary(public.meeting_function_id(meeting_id))
         or public.current_person_id() = any (owner_ids || delegate_ids));
drop policy if exists rows_delete on public.minute_rows;
create policy rows_delete on public.minute_rows for delete to authenticated
  using (public.is_function_secretary(public.meeting_function_id(meeting_id)));

-- row_updates ------------------------------------------------------------------------
drop policy if exists updates_select on public.row_updates;
create policy updates_select on public.row_updates for select to authenticated
  using (public.is_function_member(public.row_function_id(row_id)));
drop policy if exists updates_insert on public.row_updates;
create policy updates_insert on public.row_updates for insert to authenticated
  with check (public.is_function_secretary(public.row_function_id(row_id))
              or (by_person = public.current_person_id() and public.is_row_assignee(row_id)));
drop policy if exists updates_delete on public.row_updates;
create policy updates_delete on public.row_updates for delete to authenticated
  using (public.is_function_secretary(public.row_function_id(row_id)));

-- attachments --------------------------------------------------------------------------
drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments for select to authenticated
  using (public.is_function_member(function_id));
drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments for insert to authenticated
  with check (function_id = public.row_function_id(row_id)
              and (public.is_function_secretary(function_id) or public.is_row_assignee(row_id)));
drop policy if exists attachments_update on public.attachments;
create policy attachments_update on public.attachments for update to authenticated
  using (public.is_function_secretary(function_id)) with check (public.is_function_secretary(function_id));
drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments for delete to authenticated
  using (public.is_function_secretary(function_id) or uploaded_by = public.current_person_id());

-- actions --------------------------------------------------------------------------------
drop policy if exists actions_select on public.actions;
create policy actions_select on public.actions for select to authenticated
  using (public.is_function_member(function_id));
drop policy if exists actions_insert on public.actions;
create policy actions_insert on public.actions for insert to authenticated
  with check (public.is_function_secretary(function_id));
drop policy if exists actions_update on public.actions;
create policy actions_update on public.actions for update to authenticated
  using (public.is_function_secretary(function_id) or public.current_person_id() = any (owner_ids))
  with check (public.is_function_member(function_id));
drop policy if exists actions_delete on public.actions;
create policy actions_delete on public.actions for delete to authenticated
  using (public.is_function_secretary(function_id));

-- action_comments ----------------------------------------------------------------------------
drop policy if exists comments_select on public.action_comments;
create policy comments_select on public.action_comments for select to authenticated
  using (public.is_function_member(public.action_function_id(action_id)));
drop policy if exists comments_insert on public.action_comments;
create policy comments_insert on public.action_comments for insert to authenticated
  with check (public.is_function_secretary(public.action_function_id(action_id))
              or (author_id = public.current_person_id() and public.is_action_owner(action_id)));
drop policy if exists comments_delete on public.action_comments;
create policy comments_delete on public.action_comments for delete to authenticated
  using (public.is_function_secretary(public.action_function_id(action_id)));

-- recycle_bin -----------------------------------------------------------------------------------
drop policy if exists bin_select on public.recycle_bin;
create policy bin_select on public.recycle_bin for select to authenticated
  using ((function_id is not null and public.is_function_member(function_id))
         or (function_id is null and public.is_system_admin()));
drop policy if exists bin_insert on public.recycle_bin;
create policy bin_insert on public.recycle_bin for insert to authenticated
  with check ((function_id is not null and public.is_function_secretary(function_id))
              or (function_id is null and public.is_system_admin()));
drop policy if exists bin_update on public.recycle_bin;
create policy bin_update on public.recycle_bin for update to authenticated
  using (function_id is not null and public.is_function_secretary(function_id))
  with check (function_id is not null and public.is_function_secretary(function_id));
drop policy if exists bin_delete on public.recycle_bin;
create policy bin_delete on public.recycle_bin for delete to authenticated
  using ((function_id is not null and public.is_function_secretary(function_id))
         or (function_id is null and public.is_system_admin()));

-- audit_log ------------------------------------------------------------------------------------
drop policy if exists audit_insert on public.audit_log;
create policy audit_insert on public.audit_log for insert to authenticated
  with check (actor_id = public.current_person_id());
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using (public.is_system_admin());

-- -----------------------------------------------------------------------------
-- 6. Privileges: signed-in users only (anonymous visitors get nothing)
-- -----------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke execute on all functions in schema public from anon, public;
grant execute on all functions in schema public to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Storage: private bucket for point attachments (50 MB per file)
--    Object path: <function_id>/<attachment_id>/<file name>
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "bme attachments read" on storage.objects;
create policy "bme attachments read" on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and exists (
    select 1 from public.attachments a
    where a.storage_path = storage.objects.name and public.is_function_member(a.function_id)));

drop policy if exists "bme attachments upload" on storage.objects;
create policy "bme attachments upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments'
              and public.is_function_member(((storage.foldername(name))[1])::uuid));

drop policy if exists "bme attachments delete" on storage.objects;
create policy "bme attachments delete" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (
    public.is_function_secretary(((storage.foldername(name))[1])::uuid)
    or owner_id = (select auth.uid())::text
    or exists (select 1 from public.attachments a
               where a.storage_path = storage.objects.name and public.is_function_secretary(a.function_id))));

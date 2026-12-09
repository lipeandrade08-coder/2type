-- Run only in a dedicated 2Type Supabase project.
begin;
create table public.crm_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  role text not null check (role in ('admin','employee'))
);
create table public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (length(btrim(name)) between 1 and 120),
  company text not null default '' check (length(company) <= 160),
  email text not null default '' check (length(email) <= 254),
  phone text not null default '' check (length(phone) <= 40),
  service text not null default '' check (length(service) <= 100),
  source text not null default '' check (length(source) <= 100),
  channel text not null default 'manual' check (channel in ('manual','website')),
  stage text not null default 'new' check (stage in ('new','contact','proposal','negotiation','won','lost')),
  amount_cents integer check (amount_cents >= 0),
  follow_up date,
  message text not null default '' check (length(message) <= 2000),
  notes text not null default '' check (length(notes) <= 4000)
);
create index crm_leads_created_idx on public.crm_leads(created_at desc, id desc);
alter table public.crm_members enable row level security;
alter table public.crm_leads enable row level security;
revoke all on table public.crm_members, public.crm_leads from public, anon, authenticated, service_role;
grant select on public.crm_members to authenticated, service_role;
grant select on public.crm_leads to authenticated;
grant insert (name,company,email,phone,service,source,stage,amount_cents,follow_up,notes) on public.crm_leads to authenticated;
grant update (name,company,email,phone,service,source,stage,amount_cents,follow_up,notes) on public.crm_leads to authenticated;
grant insert (id,name,company,email,service,source,channel,message) on public.crm_leads to service_role;
create policy member_check on public.crm_members for select to authenticated using (user_id = (select auth.uid()));
create policy leads_read on public.crm_leads for select to authenticated
  using (exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin'));
create policy leads_create on public.crm_leads for insert to authenticated
  with check (exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin'));
create policy leads_edit on public.crm_leads for update to authenticated
  using (exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin'))
  with check (exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin'));
create table public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  assignee_id uuid not null references public.crm_members(user_id),
  kind text not null check (kind in ('task','appointment')),
  title text not null check (length(btrim(title)) between 1 and 160),
  due_at timestamptz not null,
  details text not null default '' check (length(details) <= 2000),
  status text not null default 'open' check (status in ('open','done'))
);
create index crm_tasks_assignee_due_idx on public.crm_tasks(assignee_id,due_at,id);
create index crm_tasks_due_idx on public.crm_tasks(due_at,id);
alter table public.crm_tasks enable row level security;
revoke all on public.crm_tasks from public, anon, authenticated, service_role;
grant select on public.crm_tasks to authenticated;
grant insert (assignee_id,kind,title,due_at,details,status) on public.crm_tasks to authenticated;
grant update (assignee_id,kind,title,due_at,details,status) on public.crm_tasks to authenticated;

create policy tasks_read on public.crm_tasks for select to authenticated
 using (exists (
   select 1 from public.crm_members m
   where m.user_id = (select auth.uid()) and (m.role = 'admin' or m.user_id = assignee_id)
 ));
create policy tasks_create on public.crm_tasks for insert to authenticated
 with check (exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin'));
create policy tasks_update on public.crm_tasks for update to authenticated
 using (exists (
   select 1 from public.crm_members m
   where m.user_id = (select auth.uid()) and (m.role = 'admin' or m.user_id = assignee_id)
 ))
 with check (exists (
   select 1 from public.crm_members m
   where m.user_id = (select auth.uid()) and (m.role = 'admin' or m.user_id = assignee_id)
 ));

-- Employees may change their own item's status, and nothing else.
create schema if not exists crm_private;
revoke all on schema crm_private from public;
create function crm_private.guard_task_update() returns trigger
 language plpgsql security invoker set search_path = '' as $$
begin
  if (to_jsonb(old) - 'status') is distinct from (to_jsonb(new) - 'status')
     and not exists (select 1 from public.crm_members where user_id = (select auth.uid()) and role = 'admin') then
    raise insufficient_privilege using message = 'Only administrators may edit task details';
  end if;
  return new;
end
$$;
revoke all on function crm_private.guard_task_update() from public;
create trigger guard_task_update before update on public.crm_tasks
 for each row execute function crm_private.guard_task_update();
commit;

-- StockLedger (multi-tenant). Safe to re-run.
-- Table names keep their original "dc_" / "delite_cravings_" prefixes so existing installs upgrade in place.
create extension if not exists pgcrypto;

create table if not exists public.dc_workspaces (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,            -- stored lowercase; the owner's login
  business_name text not null,
  business_type text not null default 'general-retail',
  brand_color text not null default '#005841',
  brand_logo_data_url text,
  pin_hash text not null,                   -- salted scrypt hash of the password (column name is historical)
  plan text not null default 'trial' check (plan in ('trial','active','suspended')),
  trial_ends_at timestamptz not null default now() + interval '14 days',
  paid_until timestamptz,
  role text not null default 'owner' check (role in ('owner', 'superadmin')),
  created_at timestamptz not null default now(),
  constraint dc_workspaces_username_len check (char_length(username) between 3 and 100)
);

-- Upgrade existing installations without overwriting saved branding.
alter table public.dc_workspaces add column if not exists brand_color text not null default '#005841';
alter table public.dc_workspaces add column if not exists brand_logo_data_url text;

-- Upgrading an older installation:
-- alter table public.dc_workspaces add column if not exists role text not null default 'owner' check (role in ('owner', 'superadmin'));

create table if not exists public.delite_cravings_state (
  id text primary key,                      -- = dc_workspaces.id (one row per business)
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.dc_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.dc_workspaces(id) on delete cascade,
  username text not null unique,            -- lowercase; also checked against dc_workspaces.username by the API
  pin_hash text not null,
  created_at timestamptz not null default now(),
  constraint dc_members_username_len check (char_length(username) between 3 and 100)
);
create index if not exists dc_members_workspace_idx on public.dc_members(workspace_id);
create index if not exists delite_cravings_state_updated_at_idx on public.delite_cravings_state(updated_at);

-- Row Level Security on with NO policies: only the server's service-role key can read or write.
alter table public.dc_workspaces enable row level security;
alter table public.delite_cravings_state enable row level security;
alter table public.dc_members enable row level security;

-- Defence in depth: the public API roles get no table privileges at all.
revoke all on public.dc_workspaces, public.delite_cravings_state, public.dc_members from anon, authenticated;

-- Remove a business's cloud data automatically when the workspace is deleted.
create or replace function public.dc_delete_workspace_state() returns trigger language plpgsql as $$
begin delete from public.delite_cravings_state where id = old.id::text; return old; end $$;
drop trigger if exists dc_workspace_cleanup on public.dc_workspaces;
create trigger dc_workspace_cleanup after delete on public.dc_workspaces for each row execute function public.dc_delete_workspace_state();

-- Activate a paying customer (until Paystack/Stripe billing is wired in):
-- update public.dc_workspaces set plan='active', paid_until = now() + interval '1 month' where username='customer@example.com';

-- Make an account a superadmin (unlocks the Companies tab; never expires):
-- update public.dc_workspaces set role='superadmin' where username='you@example.com';

-- ---------------------------------------------------------------------------
-- Super Admin audit log (append-only). Written by the API for company create / extend / delete.
-- No foreign keys on purpose: entries must survive deletion of the workspace they describe.
-- ---------------------------------------------------------------------------
create table if not exists public.dc_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_workspace_id uuid,
  workspace_id uuid,
  actor text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);

create index if not exists dc_audit_logs_created_at_idx on public.dc_audit_logs(created_at desc);
create index if not exists dc_audit_logs_workspace_idx on public.dc_audit_logs(workspace_id, created_at desc);
create index if not exists dc_audit_logs_actor_ws_idx on public.dc_audit_logs(actor_workspace_id, created_at desc);
create index if not exists dc_audit_logs_action_idx on public.dc_audit_logs(action, created_at desc);

alter table public.dc_audit_logs enable row level security;
revoke all on public.dc_audit_logs from anon, authenticated;

-- Append-only: block UPDATE / DELETE / TRUNCATE for every role, including the service role.
create or replace function public.dc_audit_logs_immutable() returns trigger language plpgsql as $$
begin raise exception 'dc_audit_logs is append-only'; end $$;
drop trigger if exists dc_audit_logs_no_mutate on public.dc_audit_logs;
create trigger dc_audit_logs_no_mutate before update or delete on public.dc_audit_logs
  for each row execute function public.dc_audit_logs_immutable();
drop trigger if exists dc_audit_logs_no_truncate on public.dc_audit_logs;
create trigger dc_audit_logs_no_truncate before truncate on public.dc_audit_logs
  for each statement execute function public.dc_audit_logs_immutable();


-- ---------------------------------------------------------------------------
-- Distributed authentication rate limits (atomic across Vercel instances).
-- Apply this migration before relying on cross-instance throttling.
-- API hashes usernames/IPs before sending keys; raw identifiers are not stored.
-- ---------------------------------------------------------------------------
create table if not exists public.dc_rate_limits (
  rate_key text primary key,
  hits integer not null default 0 check (hits >= 0),
  window_started_at timestamptz not null
);
alter table public.dc_rate_limits enable row level security;
revoke all on public.dc_rate_limits from anon, authenticated;

create or replace function public.dc_rate_limit(
  p_key text,
  p_window_seconds integer,
  p_increment boolean default false,
  p_reset boolean default false
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
  v_now timestamptz := clock_timestamp();
begin
  if p_key is null or length(p_key) <> 64 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate-limit arguments';
  end if;

  if p_reset then
    delete from public.dc_rate_limits where rate_key = p_key;
    return 0;
  end if;

  if p_increment then
    insert into public.dc_rate_limits(rate_key, hits, window_started_at)
    values (p_key, 1, v_now)
    on conflict (rate_key) do update
      set hits = case
        when public.dc_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds) then 1
        else public.dc_rate_limits.hits + 1
      end,
      window_started_at = case
        when public.dc_rate_limits.window_started_at <= v_now - make_interval(secs => p_window_seconds) then v_now
        else public.dc_rate_limits.window_started_at
      end
    returning hits into v_hits;
    return v_hits;
  end if;

  select case
    when window_started_at > v_now - make_interval(secs => p_window_seconds) then hits
    else 0
  end into v_hits
  from public.dc_rate_limits where rate_key = p_key;
  return coalesce(v_hits, 0);
end;
$$;

revoke all on function public.dc_rate_limit(text, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.dc_rate_limit(text, integer, boolean, boolean) to service_role;

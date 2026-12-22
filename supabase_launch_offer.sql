-- StockLedger first-100 launch offer.
-- Apply once in Supabase SQL Editor before announcing the offer.
alter table public.dc_workspaces
  add column if not exists launch_free boolean not null default false;

create table if not exists public.dc_launch_offer (
  id integer primary key check (id = 1),
  claimed_count integer not null check (claimed_count >= 0)
);
alter table public.dc_launch_offer enable row level security;
revoke all on public.dc_launch_offer from public, anon, authenticated;

-- Start the offer when this migration is applied. Existing businesses are not charged
-- against the 100 new launch places.
insert into public.dc_launch_offer (id, claimed_count)
values (1, 0)
on conflict (id) do nothing;

create or replace function public.dc_create_workspace(
  p_username text,
  p_business_name text,
  p_business_type text,
  p_pin_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed integer;
  v_launch_free boolean := false;
  v_workspace public.dc_workspaces%rowtype;
begin
  select claimed_count into v_claimed
    from public.dc_launch_offer where id = 1 for update;
  if not found then raise exception 'launch offer counter is not initialized'; end if;

  if v_claimed < 100 then
    v_launch_free := true;
    update public.dc_launch_offer set claimed_count = claimed_count + 1
      where id = 1 returning claimed_count into v_claimed;
  end if;

  insert into public.dc_workspaces (
    username, business_name, business_type, pin_hash, plan, launch_free
  ) values (
    lower(p_username), p_business_name, p_business_type, p_pin_hash,
    case when v_launch_free then 'active' else 'trial' end,
    v_launch_free
  ) returning * into v_workspace;

  return jsonb_build_object(
    'workspace', to_jsonb(v_workspace),
    'launch_free', v_launch_free,
    'remaining', greatest(0, 100 - v_claimed)
  );
end;
$$;

revoke all on function public.dc_create_workspace(text, text, text, text) from public, anon, authenticated;
grant execute on function public.dc_create_workspace(text, text, text, text) to service_role;

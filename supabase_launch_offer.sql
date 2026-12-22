-- StockLedger 36-month launch voucher.
-- Apply this migration in Supabase SQL Editor before sharing the voucher code.
-- One shared code, maximum 100 unique business redemptions.
alter table public.dc_workspaces
  add column if not exists launch_free boolean not null default false;

-- Retire the previous automatic lifetime-free launch flag, if the earlier draft was applied.
update public.dc_workspaces
set launch_free = false,
    plan = case when launch_free = true then 'trial' else plan end,
    paid_until = case when launch_free = true then null else paid_until end
where launch_free = true;

create table if not exists public.dc_subscription_vouchers (
  code text primary key,
  months integer not null check (months between 1 and 60),
  max_redemptions integer not null check (max_redemptions > 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.dc_voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  voucher_code text not null references public.dc_subscription_vouchers(code),
  workspace_id uuid not null references public.dc_workspaces(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (workspace_id)
);
alter table public.dc_subscription_vouchers enable row level security;
alter table public.dc_voucher_redemptions enable row level security;
revoke all on public.dc_subscription_vouchers from public, anon, authenticated;
revoke all on public.dc_voucher_redemptions from public, anon, authenticated;

insert into public.dc_subscription_vouchers (code, months, max_redemptions, redeemed_count, active)
values ('STOCKLEDGER-36M-100', 36, 100, 0, true)
on conflict (code) do update set months = excluded.months, max_redemptions = excluded.max_redemptions, active = true;

create or replace function public.dc_redeem_subscription_voucher(
  p_workspace_id uuid,
  p_code text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_voucher public.dc_subscription_vouchers%rowtype;
  v_workspace public.dc_workspaces%rowtype;
  v_count integer;
begin
  select * into v_voucher
    from public.dc_subscription_vouchers
   where code = upper(trim(p_code))
   for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if not v_voucher.active or (v_voucher.expires_at is not null and v_voucher.expires_at <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if exists (select 1 from public.dc_voucher_redemptions where workspace_id = p_workspace_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_redeemed');
  end if;
  if v_voucher.redeemed_count >= v_voucher.max_redemptions then
    return jsonb_build_object('ok', false, 'reason', 'exhausted');
  end if;

  update public.dc_workspaces
     set plan = 'active',
         paid_until = greatest(coalesce(paid_until, now()), now()) + make_interval(months => v_voucher.months),
         launch_free = false
   where id = p_workspace_id
   returning * into v_workspace;
  if not found then raise exception 'Workspace not found'; end if;

  insert into public.dc_voucher_redemptions (voucher_code, workspace_id)
  values (v_voucher.code, p_workspace_id);
  update public.dc_subscription_vouchers
     set redeemed_count = redeemed_count + 1
   where code = v_voucher.code;

  select redeemed_count into v_count from public.dc_subscription_vouchers where code = v_voucher.code;
  return jsonb_build_object('ok', true, 'workspace', to_jsonb(v_workspace),
    'months', v_voucher.months, 'redeemed_count', v_count);
end;
$$;

revoke all on function public.dc_redeem_subscription_voucher(uuid, text) from public, anon, authenticated;
grant execute on function public.dc_redeem_subscription_voucher(uuid, text) to service_role;

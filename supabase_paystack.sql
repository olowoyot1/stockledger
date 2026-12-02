-- StockLedger Paystack billing migration. Apply in Supabase SQL Editor before enabling live billing.
create table if not exists public.dc_payments (
  reference text primary key,
  workspace_id uuid not null references public.dc_workspaces(id) on delete cascade,
  amount_kobo bigint not null check (amount_kobo > 0),
  months integer not null check (months in (1,3,6,12)),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  transaction_id text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists dc_payments_workspace_created_idx on public.dc_payments(workspace_id, created_at desc);
alter table public.dc_payments enable row level security;
revoke all on public.dc_payments from anon, authenticated;

create or replace function public.dc_activate_subscription(
  p_reference text,
  p_transaction_id text,
  p_workspace_id uuid,
  p_amount_kobo bigint,
  p_paid_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.dc_payments%rowtype;
  v_paid_until timestamptz;
begin
  if p_reference is null or p_transaction_id is null or p_amount_kobo is null or p_amount_kobo <= 0 then
    raise exception 'invalid payment details';
  end if;
  select * into v_payment from public.dc_payments where reference = p_reference for update;
  if not found then raise exception 'unknown payment reference'; end if;
  if v_payment.workspace_id <> p_workspace_id then raise exception 'workspace mismatch'; end if;
  if v_payment.amount_kobo <> p_amount_kobo then raise exception 'payment amount mismatch'; end if;
  if v_payment.status = 'paid' then
    select paid_until into v_paid_until from public.dc_workspaces where id = p_workspace_id;
    return jsonb_build_object('ok', true, 'alreadyPaid', true, 'paidUntil', v_paid_until);
  end if;
  update public.dc_workspaces
    set plan = 'active',
        paid_until = greatest(coalesce(paid_until, clock_timestamp()), clock_timestamp())
                    + make_interval(months => v_payment.months)
    where id = p_workspace_id
    returning paid_until into v_paid_until;
  if not found then raise exception 'workspace not found'; end if;
  update public.dc_payments set status = 'paid', transaction_id = p_transaction_id,
    paid_at = coalesce(p_paid_at, clock_timestamp())
    where reference = p_reference;
  return jsonb_build_object('ok', true, 'alreadyPaid', false, 'paidUntil', v_paid_until);
end;
$$;

revoke all on function public.dc_activate_subscription(text, text, uuid, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.dc_activate_subscription(text, text, uuid, bigint, timestamptz) to service_role;
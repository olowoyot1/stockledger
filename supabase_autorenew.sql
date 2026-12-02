-- Paystack recurring authorisations. Apply after supabase_paystack.sql.
-- Authorisation codes are service-role only and are never returned to browser clients.
create table if not exists public.dc_subscriptions (
  workspace_id uuid primary key references public.dc_workspaces(id) on delete cascade,
  customer_email text not null,
  authorization_code text not null,
  last4 text,
  brand text,
  bank text,
  exp_month text,
  exp_year text,
  amount_kobo bigint not null default 0 check (amount_kobo >= 0),
  next_payment_at timestamptz not null,
  status text not null default 'active' check (status in ('active','processing','past_due','action_required','pending_activation','cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_reference text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dc_subscriptions_due_idx on public.dc_subscriptions(status,next_payment_at);
alter table public.dc_subscriptions enable row level security;
revoke all on public.dc_subscriptions from anon, authenticated;

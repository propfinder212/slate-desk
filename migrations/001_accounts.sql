create table if not exists users (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users (id),
  expires_at timestamptz not null
);

create index if not exists sessions_user_id_idx on sessions (user_id);

create table if not exists subscriptions (
  user_id text primary key references users (id),
  status text not null,
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz
);

create table if not exists waitlist (
  email text primary key,
  created_at timestamptz not null default now()
);

-- Tallinn Racing: accounts and leaderboards on Cloudflare D1.

create table if not exists users (
  id text primary key,
  email text not null unique,            -- lower case
  username text not null,
  username_lower text not null unique,
  pass text not null,                    -- pbkdf2$iterations$salt$hash
  confirmed integer not null default 0,
  created_at integer not null
);

-- session, confirm and reset tokens; only the SHA-256 of a token is stored
create table if not exists tokens (
  hash text primary key,
  user_id text not null references users (id) on delete cascade,
  kind text not null check (kind in ('session', 'confirm', 'reset')),
  expires_at integer not null
);
create index if not exists tokens_user on tokens (user_id, kind);
create index if not exists tokens_expiry on tokens (expires_at);

-- the best time per player, track and car
create table if not exists times (
  user_id text not null references users (id) on delete cascade,
  track text not null check (length(track) between 1 and 40),
  car text not null check (length(car) between 1 and 20),
  ms integer not null check (ms between 5000 and 3600000),
  set_at integer not null,
  primary key (user_id, track, car)
);
create index if not exists times_track_ms on times (track, ms);

-- request counters for rate limits
create table if not exists rate (
  key text primary key,
  n integer not null,
  reset_at integer not null
);

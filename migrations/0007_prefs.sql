-- Tallinn Racing: a player's settings (driving model and driver aids) as one small JSON per account.
create table if not exists prefs (
  user_id text primary key,
  data text not null,
  updated_at integer not null
);

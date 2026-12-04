-- Tallinn Racing: XP (every device's total per player) and ghost cars (the recording of a player's best run per board;
-- the recording itself lives in R2 under ghosts/<track>/<user_id>, this table says whose is the fastest).
create table if not exists xp (
  user_id text primary key,
  total integer not null default 0,
  updated_at integer not null
);

create table if not exists ghosts (
  track text not null,
  user_id text not null,
  ms integer not null,
  car text not null,
  set_at integer not null,
  primary key (track, user_id)
);
create index if not exists ghosts_track_ms on ghosts (track, ms);

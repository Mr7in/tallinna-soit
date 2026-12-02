-- Tallinn Racing: viewpoints and TLN tokens a player has found (kind 'view' or 'token', k = index in src/poi-data.json).
create table if not exists found (
  user_id integer not null,
  kind text not null,
  k integer not null,
  found_at integer not null,
  primary key (user_id, kind, k)
);

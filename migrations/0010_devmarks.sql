-- Tallinn Racing: map faults marked by hand in the game (B / pause menu "Märgi kaardiviga", /map/dev). Made on first use too.
create table if not exists devmarks (id text primary key, user text not null, x real not null, y real, z real not null, yaw real, cam text, kind text not null, sev integer not null, note text, state text not null, pic integer not null default 0, src text, ver text, at integer not null, upd integer not null);
create index if not exists devmarks_state on devmarks (state);

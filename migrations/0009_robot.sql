-- Tallinn Racing, robot 4 (src/robot.js, /api/robot/*): street photos against the game. Made on first use by the worker too.
create table if not exists robot_targets (id text primary key, x real, z real, kind text, why text, shots integer, worst real, at integer not null);
create table if not exists robot_shots (img text primary key, target text not null, x real, z real, h real, d real, taken integer, score real, sky real, green real, grey real, lvl text, over real, over_what text, pic text, at integer not null);
create index if not exists robot_shots_target on robot_shots (target);
create table if not exists robot_verdicts (target text primary key, verdict text not null, note text, at integer not null);

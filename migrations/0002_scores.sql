-- Tallinn Racing: leaderboards where more is better (jumps, drift combos, top speed).
-- Lap and sprint times stay in `times` (less is better).
--   jump.dist  longest jump, m          jump.air  most airtime, s        jump.h  highest jump, m
--   drift      biggest drift combo      zone.<name>  best combo in a drift zone
--   speed      top speed past a speed camera, km/h

create table if not exists scores (
  user_id text not null references users (id) on delete cascade,
  board text not null check (length(board) between 1 and 40),
  car text not null check (length(car) between 1 and 20),
  v real not null,
  set_at integer not null,
  primary key (user_id, board, car)
);
create index if not exists scores_board_v on scores (board, v);

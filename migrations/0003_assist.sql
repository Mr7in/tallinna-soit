-- Tallinn Racing: which driver-aid preset a record was set with (easy, medium, pro, custom; '' = not known).
-- Shown as a small badge next to the time on the leaderboards.
alter table times add column assist text not null default '';
alter table scores add column assist text not null default '';

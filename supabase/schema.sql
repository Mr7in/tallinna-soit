-- Tallinn Racing: accounts and leaderboards.
-- Auth is Supabase Auth with email + password and "Confirm email" on; the SMTP sender is Resend.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_.õäöüÕÄÖÜ-]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

create table if not exists public.times (
  user_id uuid not null references public.profiles on delete cascade,
  track text not null check (char_length(track) between 1 and 40),
  car text not null check (car in ('rally', 'touring', 'coupe')),
  ms integer not null check (ms between 5000 and 3600000),
  set_at timestamptz not null default now(),
  primary key (user_id, track, car)
);
create index if not exists times_track_ms on public.times (track, ms);

alter table public.profiles enable row level security;
alter table public.times enable row level security;

-- everyone can read names and times; rows are written only by the functions below
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);
drop policy if exists times_read on public.times;
create policy times_read on public.times for select using (true);

-- a profile row for every new user, with the username given at sign-up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), 'driver' || substr(new.id::text, 1, 6)));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- keep the best time per player, track and car
create or replace function public.submit_time(p_track text, p_ms integer, p_car text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.times (user_id, track, car, ms) values (auth.uid(), p_track, p_car, p_ms)
  on conflict (user_id, track, car) do update set ms = excluded.ms, set_at = now() where excluded.ms < public.times.ms;
end $$;
revoke all on function public.submit_time(text, integer, text) from public, anon;
grant execute on function public.submit_time(text, integer, text) to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- the board: each player's best time on a track, whatever the car
create or replace view public.leaderboard with (security_invoker = true) as
select distinct on (t.track, t.user_id) t.track, p.username, t.ms, t.car, t.set_at
from public.times t join public.profiles p on p.id = t.user_id
order by t.track, t.user_id, t.ms;
grant select on public.leaderboard to anon, authenticated;

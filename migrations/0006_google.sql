-- Tallinn Racing: signing in with Google. `google` holds the Google account's id (the token's `sub`);
-- an account made that way has no password (pass = 'google') until its owner sets one through "forgot password".
alter table users add column google text;
create unique index if not exists users_google on users (google) where google is not null;

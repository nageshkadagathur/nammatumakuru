-- Namma Tumakuru Connect: tables, access rules and admin actions.
-- Every table has row level security. Column grants decide which fields a member may set,
-- so status, verified, boost and counters can only change through triggers or admin_act().

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- ---------- places ----------
create table public.regions (
  id text primary key, name_en text not null, name_kn text not null,
  pin_regex text not null, live boolean not null default false, sort int not null default 0
);
create table public.areas (
  id int generated always as identity primary key,
  region_id text not null references public.regions, name_en text not null, name_kn text not null,
  sort int not null default 0, unique (region_id, name_en)
);

-- ---------- people ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  region_id text not null references public.regions,
  area_id int not null references public.areas,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  bio text not null default '' check (char_length(bio) <= 200),
  is_private boolean not null default true,
  verified boolean not null default false,
  is_admin boolean not null default false,
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);
-- Phone and PIN are kept apart from the public profile.
create table public.member_contacts (
  id uuid primary key references public.profiles on delete cascade,
  phone text not null unique check (phone ~ '^[6-9][0-9]{9}$'),
  pin text not null, consented_at timestamptz not null default now()
);
create table public.waitlist (
  phone text primary key check (phone ~ '^[6-9][0-9]{9}$'),
  pin text not null check (pin ~ '^[0-9]{6}$'), created_at timestamptz not null default now()
);
create table private.attempts (ip text not null, at timestamptz not null default now());
create index on private.attempts (ip, at);

create table public.follows (
  follower_id uuid not null default auth.uid() references public.profiles on delete cascade,
  followee_id uuid not null references public.profiles on delete cascade,
  accepted boolean not null default false, created_at timestamptz not null default now(),
  primary key (follower_id, followee_id), check (follower_id <> followee_id)
);
create index on public.follows (followee_id);

-- ---------- businesses ----------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles on delete cascade,
  region_id text not null references public.regions,
  area_id int not null references public.areas,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  category text not null check (category in ('food','vehicles','home','health','farming','services','shops','civic')),
  keywords text not null default '' check (char_length(keywords) <= 120),
  phone text not null check (phone ~ '^[0-9]{3,12}$'),
  whatsapp boolean not null default false,
  hours text not null default '' check (char_length(hours) <= 80),
  address text not null default '' check (char_length(address) <= 200),
  about text not null default '' check (char_length(about) <= 600),
  photo_path text check (char_length(photo_path) <= 200),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  verified boolean not null default false,
  rating_sum int not null default 0, rating_count int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.businesses (region_id, status, category);
create index on public.businesses (owner_id);
create index on public.businesses (area_id);
create index on public.businesses (photo_path);

create table public.reviews (
  business_id uuid not null references public.businesses on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  stars int not null check (stars between 1 and 5),
  body text not null default '' check (char_length(body) <= 600),
  created_at timestamptz not null default now(), primary key (business_id, author_id)
);
create index on public.reviews (author_id);

-- ---------- community ----------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  business_id uuid references public.businesses on delete cascade,
  region_id text not null references public.regions,
  body text not null default '' check (char_length(body) <= 1000),
  photo_path text check (char_length(photo_path) <= 200),
  hidden boolean not null default false, boosted_until timestamptz,
  like_count int not null default 0, comment_count int not null default 0,
  created_at timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or photo_path is not null)
);
create index on public.posts (region_id, created_at desc);
create index on public.posts (author_id, created_at desc);
create index on public.posts (business_id);
create index on public.posts (photo_path);
create table public.post_likes (
  post_id uuid not null references public.posts on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  primary key (post_id, author_id)
);
create index on public.post_likes (author_id);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 400),
  hidden boolean not null default false, created_at timestamptz not null default now()
);
create index on public.comments (post_id, created_at);
create index on public.comments (author_id, created_at);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  region_id text not null references public.regions,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  place text not null check (char_length(btrim(place)) between 2 and 120),
  starts_at timestamptz not null,
  about text not null default '' check (char_length(about) <= 1000),
  hidden boolean not null default false, going_count int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.events (region_id, starts_at);
create index on public.events (author_id, created_at);
create table public.event_rsvps (
  event_id uuid not null references public.events on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  primary key (event_id, author_id)
);
create index on public.event_rsvps (author_id);

-- ---------- quick requests ----------
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  region_id text not null references public.regions,
  area_id int not null references public.areas,
  category text not null, needed text not null check (needed in ('today','tomorrow','week')),
  body text not null check (char_length(btrim(body)) between 5 and 500),
  closed boolean not null default false, hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.requests (region_id, created_at desc);
create index on public.requests (author_id, created_at);
create index on public.requests (area_id);
create table public.replies (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  business_id uuid not null references public.businesses on delete cascade,
  body text not null check (char_length(btrim(body)) between 2 and 400),
  created_at timestamptz not null default now()
);
create index on public.replies (request_id, created_at);
create index on public.replies (author_id, created_at);
create index on public.replies (business_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null check (kind in ('post','comment','event','business','request','profile','review')),
  target_id uuid not null, reason text not null check (char_length(btrim(reason)) between 2 and 300),
  done boolean not null default false, created_at timestamptz not null default now()
);
create index on public.reports (done, created_at);
create index on public.reports (author_id, created_at);

-- ---------- helpers ----------
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and is_admin and not suspended) $$;

create function private.is_active() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and not suspended) $$;

-- Business posts are public. Personal posts follow the author's privacy setting.
create function private.can_see(author uuid, business uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select author = auth.uid() or exists (
     select 1 from public.profiles p where p.id = author and not p.suspended and (
       exists (select 1 from public.businesses b where b.id = business and b.status = 'approved')
       or (business is null and (not p.is_private
         or exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followee_id = author and f.accepted))))) $$;

create function private.owns_business(b uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.businesses where id = b and owner_id = auth.uid() and status = 'approved') $$;

grant execute on all functions in schema private to anon, authenticated;

-- ---------- triggers ----------
create function private.set_region() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select region_id into new.region_id from public.profiles where id = auth.uid();
  return new;
end $$;
create trigger region before insert on public.posts for each row execute function private.set_region();
create trigger region before insert on public.events for each row execute function private.set_region();
create trigger region before insert on public.requests for each row execute function private.set_region();

create function private.check_event() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.starts_at < now() or new.starts_at > now() + interval '1 year' then
    raise exception 'event_date' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger event_date before insert on public.events for each row execute function private.check_event();

-- Listings by an admin go live at once. Others wait for approval, and wait again if key details change.
create function private.moderate_business() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select region_id into new.region_id from public.profiles where id = auth.uid();
    new.status := case when private.is_admin() then 'approved' else 'pending' end;
  elsif auth.uid() is not null and not private.is_admin()
    and (new.name, new.phone, new.category, new.address, new.about, new.keywords, new.photo_path)
        is distinct from (old.name, old.phone, old.category, old.address, old.about, old.keywords, old.photo_path) then
    new.status := 'pending'; new.verified := false;
  end if;
  if not exists (select 1 from public.areas where id = new.area_id and region_id = new.region_id) then
    raise exception 'bad_area' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger moderate before insert or update on public.businesses for each row execute function private.moderate_business();

create function private.set_follow() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select not is_private into new.accepted from public.profiles where id = new.followee_id;
  return new;
end $$;
create trigger follow before insert on public.follows for each row execute function private.set_follow();

-- A simple brake on spam: N rows an hour for each member and table.
create function private.throttle() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if private.is_admin() then return new; end if;
  execute format('select count(*) from public.%I where author_id = $1 and created_at > now() - interval ''1 hour''', tg_table_name)
    into n using auth.uid();
  if n >= tg_argv[0]::int then raise exception 'too_many' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger throttle before insert on public.posts for each row execute function private.throttle('10');
create trigger throttle before insert on public.comments for each row execute function private.throttle('40');
create trigger throttle before insert on public.events for each row execute function private.throttle('5');
create trigger throttle before insert on public.requests for each row execute function private.throttle('5');
create trigger throttle before insert on public.replies for each row execute function private.throttle('30');
create trigger throttle before insert on public.reviews for each row execute function private.throttle('10');
create trigger throttle before insert on public.reports for each row execute function private.throttle('10');

create function private.count_rows() returns trigger language plpgsql security definer set search_path = '' as $$
declare d int := case tg_op when 'INSERT' then 1 else -1 end;
begin
  if tg_table_name = 'post_likes' then
    update public.posts set like_count = like_count + d where id = coalesce(new.post_id, old.post_id);
  elsif tg_table_name = 'comments' then
    update public.posts set comment_count = comment_count + d where id = coalesce(new.post_id, old.post_id);
  else
    update public.events set going_count = going_count + d where id = coalesce(new.event_id, old.event_id);
  end if;
  return null;
end $$;
create trigger counts after insert or delete on public.post_likes for each row execute function private.count_rows();
create trigger counts after insert or delete on public.comments for each row execute function private.count_rows();
create trigger counts after insert or delete on public.event_rsvps for each row execute function private.count_rows();

create function private.count_reviews() returns trigger language plpgsql security definer set search_path = '' as $$
declare b uuid := coalesce(new.business_id, old.business_id);
begin
  update public.businesses set
    rating_sum = (select coalesce(sum(stars), 0) from public.reviews where business_id = b),
    rating_count = (select count(*) from public.reviews where business_id = b) where id = b;
  return null;
end $$;
create trigger counts after insert or update or delete on public.reviews for each row execute function private.count_reviews();

-- ---------- access rules ----------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on public.regions, public.areas, public.profiles, public.businesses, public.reviews,
  public.posts, public.comments, public.events to anon, authenticated;
grant select on public.member_contacts, public.waitlist, public.follows, public.post_likes, public.event_rsvps,
  public.requests, public.replies, public.reports to authenticated;

grant update (name, bio, is_private, area_id) on public.profiles to authenticated;
grant insert (followee_id), update (accepted), delete on public.follows to authenticated;
grant insert (owner_id, area_id, name, category, keywords, phone, whatsapp, hours, address, about, photo_path),
      update (area_id, name, category, keywords, phone, whatsapp, hours, address, about, photo_path), delete on public.businesses to authenticated;
grant insert (business_id, stars, body), delete on public.reviews to authenticated;
grant insert (business_id, body, photo_path), delete on public.posts to authenticated;
grant insert (post_id), delete on public.post_likes to authenticated;
grant insert (post_id, body), delete on public.comments to authenticated;
grant insert (title, place, starts_at, about), delete on public.events to authenticated;
grant insert (event_id), delete on public.event_rsvps to authenticated;
grant insert (area_id, category, needed, body), update (closed), delete on public.requests to authenticated;
grant insert (request_id, business_id, body), delete on public.replies to authenticated;
grant insert (kind, target_id, reason) on public.reports to authenticated;
grant all on all tables in schema public to service_role;

create policy read on public.regions for select using (true);
create policy read on public.areas for select using (true);
create policy read on public.profiles for select using (not suspended or id = (select auth.uid()) or (select private.is_admin()));
create policy edit on public.profiles for update to authenticated using (id = (select auth.uid()) and not suspended)
  with check (id = (select auth.uid()) and area_id in (select a.id from public.areas a where a.region_id = profiles.region_id));
create policy read on public.member_contacts for select to authenticated using (id = (select auth.uid()) or (select private.is_admin()));
create policy read on public.waitlist for select to authenticated using ((select private.is_admin()));

create policy read on public.follows for select to authenticated using ((select auth.uid()) in (follower_id, followee_id));
create policy add on public.follows for insert to authenticated with check (follower_id = (select auth.uid()) and (select private.is_active()));
create policy accept on public.follows for update to authenticated using (followee_id = (select auth.uid())) with check (followee_id = (select auth.uid()));
create policy remove on public.follows for delete to authenticated using ((select auth.uid()) in (follower_id, followee_id));

create policy read on public.businesses for select using (status = 'approved' or owner_id = (select auth.uid()) or (select private.is_admin()));
create policy add on public.businesses for insert to authenticated
  with check ((select private.is_active()) and (owner_id = (select auth.uid()) or (owner_id is null and (select private.is_admin()))));
create policy edit on public.businesses for update to authenticated
  using ((owner_id = (select auth.uid()) and (select private.is_active())) or (select private.is_admin()));
create policy remove on public.businesses for delete to authenticated using (owner_id = (select auth.uid()) or (select private.is_admin()));

create policy read on public.reviews for select using (exists (select 1 from public.businesses b where b.id = business_id));
create policy add on public.reviews for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and exists (select 1 from public.businesses b where b.id = business_id and b.status = 'approved' and b.owner_id is distinct from (select auth.uid())));
create policy remove on public.reviews for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.posts for select using ((not hidden and private.can_see(author_id, business_id)) or (select private.is_admin()));
create policy add on public.posts for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and (business_id is null or private.owns_business(business_id))
  and (photo_path is null or photo_path like (select auth.uid())::text || '/%'));
create policy remove on public.posts for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.post_likes for select to authenticated using (author_id = (select auth.uid()));
create policy add on public.post_likes for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and exists (select 1 from public.posts p where p.id = post_id));
create policy remove on public.post_likes for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.comments for select using ((not hidden and exists (select 1 from public.posts p where p.id = post_id)) or (select private.is_admin()));
create policy add on public.comments for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and exists (select 1 from public.posts p where p.id = post_id));
create policy remove on public.comments for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.events for select using (not hidden or (select private.is_admin()));
create policy add on public.events for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active()));
create policy remove on public.events for delete to authenticated using (author_id = (select auth.uid()));
create policy read on public.event_rsvps for select to authenticated using (author_id = (select auth.uid()));
create policy add on public.event_rsvps for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and exists (select 1 from public.events e where e.id = event_id));
create policy remove on public.event_rsvps for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.requests for select to authenticated using ((not hidden and (select private.is_active())) or (select private.is_admin()));
create policy add on public.requests for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active()));
create policy edit on public.requests for update to authenticated using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy remove on public.requests for delete to authenticated using (author_id = (select auth.uid()));
create policy read on public.replies for select to authenticated using (author_id = (select auth.uid()) or (select private.is_admin())
  or exists (select 1 from public.requests r where r.id = request_id and r.author_id = (select auth.uid())));
create policy add on public.replies for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and private.owns_business(business_id) and exists (select 1 from public.requests r where r.id = request_id and not r.closed));
create policy remove on public.replies for delete to authenticated using (author_id = (select auth.uid()));

create policy read on public.reports for select to authenticated using ((select private.is_admin()));
create policy add on public.reports for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active()));

-- ---------- admin ----------
create function public.admin_act(kind text, target uuid, act text, arg text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  if not private.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
  case kind || ':' || act
    when 'business:approve' then update public.businesses set status = 'approved' where id = target;
    when 'business:reject' then update public.businesses set status = 'rejected', verified = false where id = target;
    when 'business:verify' then update public.businesses set verified = not verified where id = target;
    when 'business:assign' then
      select id into who from public.member_contacts where phone = arg;
      if who is null then raise exception 'no_member' using errcode = 'P0001'; end if;
      update public.businesses set owner_id = who where id = target;
    when 'profile:verify' then update public.profiles set verified = not verified where id = target;
    when 'profile:suspend' then update public.profiles set suspended = not suspended where id = target and not is_admin;
    when 'post:hide' then update public.posts set hidden = not hidden where id = target;
    when 'post:boost' then update public.posts set boosted_until = now() + interval '3 days' where id = target and business_id is not null;
    when 'comment:hide' then update public.comments set hidden = not hidden where id = target;
    when 'event:hide' then update public.events set hidden = not hidden where id = target;
    when 'request:hide' then update public.requests set hidden = not hidden where id = target;
    when 'report:done' then update public.reports set done = true where id = target;
    else raise exception 'bad_action' using errcode = 'P0001';
  end case;
end $$;
revoke execute on function public.admin_act from public, anon;
grant execute on function public.admin_act to authenticated;

-- Used only by the "account" edge function, with the service role.
create function public.allow_attempt(client_ip text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from private.attempts where at < now() - interval '1 day';
  insert into private.attempts (ip) values (client_ip);
  return (select count(*) from private.attempts where ip = client_ip and at > now() - interval '1 hour') <= 40;
end $$;
create function public.create_member(member uuid, p_name text, p_phone text, p_pin text, p_area int, p_private boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  select a.region_id into r from public.areas a join public.regions g on g.id = a.region_id
    where a.id = p_area and g.live and p_pin ~ g.pin_regex;
  if r is null then raise exception 'bad_place' using errcode = 'P0001'; end if;
  insert into public.profiles (id, region_id, area_id, name, is_private) values (member, r, p_area, btrim(p_name), p_private);
  insert into public.member_contacts (id, phone, pin) values (member, p_phone, p_pin);
end $$;
revoke execute on function public.allow_attempt, public.create_member from public, anon, authenticated;
grant execute on function public.allow_attempt, public.create_member to service_role;

-- ---------- photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 2097152, array['image/jpeg']);
-- A photo can be opened only by someone who can see the post or business that uses it.
create policy "photos read" on storage.objects for select using (bucket_id = 'photos' and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or exists (select 1 from public.posts p where p.photo_path = objects.name)
  or exists (select 1 from public.businesses b where b.photo_path = objects.name)));
create policy "photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_active()));
create policy "photos remove" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- places data ----------
-- To open a taluk later: add its areas, set live = true, and add a region picker to the sign-up form.
insert into public.regions (id, name_en, name_kn, pin_regex, live, sort) values
  ('tumakuru-city','Tumakuru city','ತುಮಕೂರು ನಗರ','^57210[1-7]$',true,0),
  ('gubbi','Gubbi','ಗುಬ್ಬಿ','^572[0-9]{3}$',false,1),('kunigal','Kunigal','ಕುಣಿಗಲ್','^572[0-9]{3}$',false,2),
  ('tiptur','Tiptur','ತಿಪಟೂರು','^572[0-9]{3}$',false,3),('sira','Sira','ಶಿರಾ','^572[0-9]{3}$',false,4),
  ('madhugiri','Madhugiri','ಮಧುಗಿರಿ','^572[0-9]{3}$',false,5),('koratagere','Koratagere','ಕೊರಟಗೆರೆ','^572[0-9]{3}$',false,6),
  ('chiknayakanhalli','Chiknayakanhalli','ಚಿಕ್ಕನಾಯಕನಹಳ್ಳಿ','^572[0-9]{3}$',false,7),
  ('turuvekere','Turuvekere','ತುರುವೇಕೆರೆ','^572[0-9]{3}$',false,8),('pavagada','Pavagada','ಪಾವಗಡ','^5612[0-9]{2}$',false,9);
insert into public.areas (region_id, name_en, name_kn, sort) values
  ('tumakuru-city','Ashok Nagar','ಅಶೋಕ ನಗರ',1),('tumakuru-city','Batawadi','ಬಟವಾಡಿ',2),('tumakuru-city','B.H. Road','ಬಿ.ಎಚ್. ರಸ್ತೆ',3),
  ('tumakuru-city','Chickpet','ಚಿಕ್ಕಪೇಟೆ',4),('tumakuru-city','Gandhinagar','ಗಾಂಧಿನಗರ',5),('tumakuru-city','Jayanagar','ಜಯನಗರ',6),
  ('tumakuru-city','Kyathasandra','ಕ್ಯಾತಸಂದ್ರ',7),('tumakuru-city','M.G. Road','ಎಂ.ಜಿ. ರಸ್ತೆ',8),('tumakuru-city','Maralur','ಮರಳೂರು',9),
  ('tumakuru-city','Saraswathipuram','ಸರಸ್ವತಿಪುರಂ',10),('tumakuru-city','Shettihalli','ಶೆಟ್ಟಿಹಳ್ಳಿ',11),('tumakuru-city','Shira Gate','ಶಿರಾ ಗೇಟ್',12),
  ('tumakuru-city','S.I.T. Extension','ಎಸ್.ಐ.ಟಿ. ಬಡಾವಣೆ',13),('tumakuru-city','S.S. Puram','ಎಸ್.ಎಸ್. ಪುರಂ',14),
  ('tumakuru-city','Upparahalli','ಉಪ್ಪಾರಹಳ್ಳಿ',15),('tumakuru-city','Vidyanagar','ವಿದ್ಯಾನಗರ',16),('tumakuru-city','Other area','ಇತರೆ ಪ್ರದೇಶ',99);

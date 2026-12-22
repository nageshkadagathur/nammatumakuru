-- A member is a resident of the city whose PIN code they joined with, and a visitor in every other city.
-- Someone who lives in one city and has a hometown in another is a resident of both.
-- The PIN code is what the member typed: nobody has checked an address. An admin can take the badge away.
alter table public.profiles alter column verified set default true,
  add column hometown_region_id text references public.regions,
  add column hometown_area_id int references public.areas,
  add check ((hometown_region_id is null) = (hometown_area_id is null) and hometown_region_id <> region_id);
alter table public.member_contacts add column hometown_pin text;
create index on public.profiles (region_id);
create index on public.profiles (hometown_region_id);

create function private.is_resident(region text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and region in (region_id, hometown_region_id)) $$;

-- Adds a second city. living = true means the member has moved: the old city becomes the hometown.
create function public.add_city(p_pin text, p_area int, living boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r text; me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid() and not suspended;
  if me.id is null then raise exception 'not_member' using errcode = '42501'; end if;
  select a.region_id into r from public.areas a join public.regions g on g.id = a.region_id
    where a.id = p_area and g.live and p_pin ~ g.pin_regex;
  if r is null or r = me.region_id then raise exception 'bad_place' using errcode = 'P0001'; end if;
  if living then
    update public.profiles set hometown_region_id = region_id, hometown_area_id = area_id, region_id = r, area_id = p_area where id = me.id;
    update public.member_contacts set hometown_pin = pin, pin = p_pin where id = me.id;
  else
    update public.profiles set hometown_region_id = r, hometown_area_id = p_area where id = me.id;
    update public.member_contacts set hometown_pin = p_pin where id = me.id;
  end if;
end $$;
create function public.remove_hometown() returns void language sql security definer set search_path = '' as $$
  update public.profiles set hometown_region_id = null, hometown_area_id = null where id = auth.uid();
  update public.member_contacts set hometown_pin = null where id = auth.uid();
$$;
revoke execute on function public.add_city, public.remove_hometown from public, anon;
grant execute on function public.add_city, public.remove_hometown to authenticated;

-- Visitors can post in a city they are visiting. Those posts are marked, so a city's main feed stays with its residents.
-- Events are created by a city's residents. Everything else is open to visitors.
alter table public.posts add column by_visitor boolean not null default false;
grant insert (region_id) on public.posts to authenticated;
create or replace function private.set_region() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'requests' then
    new.region_id := private.open_region(new.area_id);
  elsif tg_table_name = 'events' then
    if not exists (select 1 from public.regions where id = new.region_id and live) then new.region_id := null;
    elsif not private.is_resident(new.region_id) and not private.is_admin() then
      raise exception 'visitor_only' using errcode = 'P0001';
    end if;
  elsif new.business_id is not null then
    select region_id into new.region_id from public.businesses where id = new.business_id;
  else
    if new.region_id is null then select region_id into new.region_id from public.profiles where id = auth.uid(); end if;
    if not exists (select 1 from public.regions where id = new.region_id and live) then new.region_id := null; end if;
    new.by_visitor := not private.is_resident(new.region_id);
  end if;
  if new.region_id is null then raise exception 'bad_place' using errcode = 'P0001'; end if;
  return new;
end $$;

-- Cabs and goods vehicles: a booking is a request with a pick-up, a drop and a time.
alter table public.businesses drop constraint businesses_category_check,
  add constraint businesses_category_check check (category in ('food','cabs','trucks','vehicles','home','health','farming','services','shops','civic'));
alter table public.requests alter column needed drop not null,
  add column trip_from text check (char_length(btrim(trip_from)) between 2 and 120),
  add column trip_to text check (char_length(btrim(trip_to)) between 2 and 120),
  add column trip_at timestamptz,
  add column chosen_reply uuid references public.replies on delete set null,
  add constraint request_shape check (case when category in ('cabs','trucks')
    then trip_from is not null and trip_to is not null and trip_at is not null
    else needed is not null and trip_from is null and trip_to is null and trip_at is null end);
create index on public.requests (chosen_reply);
grant insert (trip_from, trip_to, trip_at), update (chosen_reply) on public.requests to authenticated;

create function private.check_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.trip_at is not null and (new.trip_at < now() - interval '10 minutes' or new.trip_at > now() + interval '60 days') then
    raise exception 'trip_date' using errcode = 'P0001';
  end if;
  if new.chosen_reply is not null and not exists (select 1 from public.replies where id = new.chosen_reply and request_id = new.id) then
    raise exception 'bad_reply' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_request before insert or update on public.requests for each row execute function private.check_request();

-- A trip says where someone will be and when, so only listed drivers of that kind in that city can see it.
create function private.drives(kind text, region text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.businesses where owner_id = auth.uid() and status = 'approved' and category = kind and region_id = region) $$;
grant execute on all functions in schema private to anon, authenticated;
drop policy read on public.requests;
create policy read on public.requests for select to authenticated using (author_id = (select auth.uid()) or (select private.is_admin())
  or (not hidden and (select private.is_active()) and (trip_at is null or private.drives(category, region_id))));
drop policy add on public.replies;
create policy add on public.replies for insert to authenticated with check (author_id = (select auth.uid()) and (select private.is_active())
  and private.owns_business(business_id) and exists (select 1 from public.requests r join public.businesses b on b.id = business_id
    where r.id = request_id and not r.closed and (r.trip_at is null or b.category = r.category)));

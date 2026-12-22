-- Bengaluru opens beside Tumakuru city.
-- To close it again: update public.regions set live = false where id = 'bengaluru';
-- That stops new sign-ups, listings, requests and events there, and removes it from the city menu.
create function private.open_region(area int) returns text language sql stable security definer set search_path = '' as
$$ select r.id from public.areas a join public.regions r on r.id = a.region_id where a.id = area and r.live $$;

-- Requests belong to the city of the chosen area. Business posts follow the business. Personal posts follow the member.
create or replace function private.set_region() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'requests' then
    new.region_id := private.open_region(new.area_id);
  elsif tg_table_name = 'events' then
    if not exists (select 1 from public.regions where id = new.region_id and live) then new.region_id := null; end if;
  elsif new.business_id is not null then
    select region_id into new.region_id from public.businesses where id = new.business_id;
  else
    select region_id into new.region_id from public.profiles where id = auth.uid();
  end if;
  if new.region_id is null then raise exception 'bad_place' using errcode = 'P0001'; end if;
  return new;
end $$;
-- Older copies of the app do not send a city with an event.
alter table public.events alter column region_id set default 'tumakuru-city';
grant insert (region_id) on public.events to authenticated;

create or replace function private.moderate_business() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.area_id <> old.area_id then
    new.region_id := private.open_region(new.area_id);
    if new.region_id is null then raise exception 'bad_place' using errcode = 'P0001'; end if;
  end if;
  if tg_op = 'INSERT' then
    new.status := case when private.is_admin() then 'approved' else 'pending' end;
  elsif auth.uid() is not null and not private.is_admin()
    and (new.name, new.phone, new.category, new.address, new.about, new.keywords, new.photo_path)
        is distinct from (old.name, old.phone, old.category, old.address, old.about, old.keywords, old.photo_path) then
    new.status := 'pending'; new.verified := false;
  end if;
  return new;
end $$;

update public.regions set sort = sort + 1 where id <> 'tumakuru-city';
insert into public.regions (id, name_en, name_kn, pin_regex, live, sort) values ('bengaluru','Bengaluru','ಬೆಂಗಳೂರು','^56[02][0-9]{3}$',true,1);
insert into public.areas (region_id, name_en, name_kn, sort) values
  ('bengaluru','Banashankari','ಬನಶಂಕರಿ',1),('bengaluru','Basavanagudi','ಬಸವನಗುಡಿ',2),('bengaluru','BTM Layout','ಬಿಟಿಎಂ ಲೇಔಟ್',3),
  ('bengaluru','Dasarahalli','ದಾಸರಹಳ್ಳಿ',4),('bengaluru','Electronic City','ಎಲೆಕ್ಟ್ರಾನಿಕ್ ಸಿಟಿ',5),('bengaluru','Hebbal','ಹೆಬ್ಬಾಳ',6),
  ('bengaluru','HSR Layout','ಎಚ್‌ಎಸ್‌ಆರ್ ಲೇಔಟ್',7),('bengaluru','Indiranagar','ಇಂದಿರಾನಗರ',8),('bengaluru','Jalahalli','ಜಾಲಹಳ್ಳಿ',9),
  ('bengaluru','Jayanagar','ಜಯನಗರ',10),('bengaluru','J.P. Nagar','ಜೆ.ಪಿ. ನಗರ',11),('bengaluru','K.R. Puram','ಕೆ.ಆರ್. ಪುರಂ',12),
  ('bengaluru','Kengeri','ಕೆಂಗೇರಿ',13),('bengaluru','Koramangala','ಕೋರಮಂಗಲ',14),('bengaluru','Majestic','ಮೆಜೆಸ್ಟಿಕ್',15),
  ('bengaluru','Malleshwaram','ಮಲ್ಲೇಶ್ವರಂ',16),('bengaluru','Marathahalli','ಮಾರತಹಳ್ಳಿ',17),('bengaluru','Nagarabhavi','ನಾಗರಭಾವಿ',18),
  ('bengaluru','Nelamangala','ನೆಲಮಂಗಲ',19),('bengaluru','Peenya','ಪೀಣ್ಯ',20),('bengaluru','Rajajinagar','ರಾಜಾಜಿನಗರ',21),
  ('bengaluru','Vijayanagar','ವಿಜಯನಗರ',22),('bengaluru','Whitefield','ವೈಟ್‌ಫೀಲ್ಡ್',23),('bengaluru','Yelahanka','ಯಲಹಂಕ',24),
  ('bengaluru','Yeshwanthpur','ಯಶವಂತಪುರ',25),('bengaluru','Other area','ಇತರೆ ಪ್ರದೇಶ',99);

-- The app's main name follows the city; "Connect" stays small beside it.
alter table public.regions add column brand_en text, add column brand_kn text;
update public.regions set brand_en = 'Namma ' || replace(name_en, ' city', ''), brand_kn = 'ನಮ್ಮ ' || replace(name_kn, ' ನಗರ', '');
alter table public.regions alter column brand_en set not null, alter column brand_kn set not null;

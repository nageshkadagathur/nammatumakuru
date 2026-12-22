-- Bengaluru businesses start in Indiranagar and Koramangala. Residents can join from any area.
-- To add an area: update public.areas set listings = true where region_id = 'bengaluru' and name_en = 'Jayanagar';
alter table public.areas add column listings boolean not null default true;
update public.areas set listings = false where region_id = 'bengaluru' and name_en not in ('Indiranagar', 'Koramangala');

create or replace function private.moderate_business() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.area_id <> old.area_id then
    new.region_id := private.open_region(new.area_id);
    if new.region_id is null or not (select listings from public.areas where id = new.area_id) then
      raise exception 'bad_place' using errcode = 'P0001';
    end if;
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

-- v18: רק משתמשי הטיול (admin, t1-t4 @our-trip.app) מקבלים פרופיל.
-- הפרויקט משותף גם לאתר אחר (טבלאות broosh_*), והנרשמים שם לא אמורים להפוך למטיילות.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text := split_part(new.email, '@', 1);
begin
  if new.email is null or new.email not like '%@our-trip.app' or s not in ('admin', 't1', 't2', 't3', 't4') then
    return new;
  end if;
  insert into public.profiles (id, slug, display_name, color, is_admin, is_traveler)
  values (
    new.id, s,
    case s when 'admin' then 'מנהל' else s end,
    case s when 't1' then '#d9467a' when 't2' then '#2f7fd6'
           when 't3' then '#e08a00' when 't4' then '#7a4fd6' else '#5b6470' end,
    s = 'admin', s <> 'admin')
  on conflict (id) do nothing;
  return new;
end $$;

-- המשתמשת של האתר השני: מוציאים אותה מהטיול בלבד (החשבון והרשאות האתר השני — broosh_admins — נשארים)
delete from public.profiles where id = 'be179298-4b42-4eda-88b0-8a04226a719a' and slug = 'gilitas';

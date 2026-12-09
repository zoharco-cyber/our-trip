-- v20: עריכת הזמנות — פרטים לפי סוג, מי בהזמנה, קובץ מצורף
alter table public.bookings add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.bookings add column if not exists people uuid[];          -- null = כולן
alter table public.bookings add column if not exists file_path text;         -- בתוך photos/bookings/<id>/…
alter table public.bookings add column if not exists file_name text;
alter table public.bookings add column if not exists file_mime text;
alter table public.bookings add column if not exists updated_at timestamptz;

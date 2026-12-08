-- v19: "לא רלוונטי לי" במשימות לפני הטיסה — שורה ב-pretrip_done עם skipped=true
-- (התזכורת של 10:00 כבר מדלגת על כל שורה ב-pretrip_done, אז גם משימה שסומנה "לא רלוונטי" לא תזכיר)
alter table public.pretrip_done add column if not exists skipped boolean not null default false;
drop policy if exists own_update on public.pretrip_done;
create policy own_update on public.pretrip_done for update using (user_id = auth.uid()) with check (user_id = auth.uid());

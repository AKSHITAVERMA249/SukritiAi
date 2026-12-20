-- Atomic stock purchase RPC (prevents concurrent update race condition in logPurchaseLive)
create or replace function public.log_stock_purchase(
  p_elder_id uuid,
  p_medicine_id uuid,
  p_quantity numeric,
  p_logged_by uuid default auth.uid()
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next numeric;
begin
  if p_quantity <= 0 then
    raise exception 'purchase quantity must be positive';
  end if;
  if not public.is_guardian(p_elder_id, 'secondary') then
    raise exception 'not authorized to log stock purchase for elder %', p_elder_id
      using errcode = '42501';
  end if;

  insert into public.stock_purchases (elder_id, medicine_id, quantity, logged_by)
  values (p_elder_id, p_medicine_id, p_quantity, p_logged_by);

  update public.medicine_stock
  set units_remaining = round((units_remaining + p_quantity)::numeric, 2),
      updated_at = now()
  where elder_id = p_elder_id
    and medicine_id = p_medicine_id
  returning units_remaining into v_next;

  if v_next is null then
    raise exception 'medicine_stock row not found for medicine %', p_medicine_id;
  end if;

  return v_next;
end;
$$;

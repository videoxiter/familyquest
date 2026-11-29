-- Вызывать может только серверный шлюз после проверки сессии в Supabase Auth.
create or replace function public.admin_password_target(p_actor uuid, p_member uuid)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare
  v_owner uuid;
  v_family uuid;
  v_target uuid;
begin
  select m.id, m.family_id into v_owner, v_family
  from public.members m join public.family_task_owners o on o.member_id = m.id and o.family_id = m.family_id
  where m.user_id = p_actor and m.role = 'admin' and m.deleted_at is null;
  if not found or p_member = v_owner then raise exception 'forbidden'; end if;

  select user_id into v_target from public.members
  where id = p_member and family_id = v_family and deleted_at is null;
  if not found then raise exception 'forbidden'; end if;
  if v_target is null then raise exception 'account_not_active'; end if;
  return v_target;
end;
$$;

revoke all on function public.admin_password_target(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_password_target(uuid,uuid) to service_role;

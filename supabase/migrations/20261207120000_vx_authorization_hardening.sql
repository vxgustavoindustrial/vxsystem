-- Protect the role and file authorization boundary used by the new licensing modules.
begin;
create policy vx_ops_profiles_insert_guard on public.profiles as restrictive for insert to authenticated with check(public.vx_ops_admin());
create policy vx_ops_profiles_update_guard on public.profiles as restrictive for update to authenticated using(public.vx_ops_admin()) with check(public.vx_ops_admin());
create policy vx_ops_profiles_delete_guard on public.profiles as restrictive for delete to authenticated using(public.vx_ops_admin());
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,full_name,email,role)
 values(new.id,coalesce(new.raw_user_meta_data->>'full_name',new.email),new.email,'client');
 return new;
end $$;
create or replace function public.update_team_member(member_id uuid,new_name text,new_email text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 update auth.users set email=new_email,raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||jsonb_build_object('full_name',new_name) where id=member_id;
 update public.profiles set full_name=new_name,email=new_email where id=member_id;
end $$;
create or replace function public.delete_team_member(member_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 if member_id=auth.uid() then raise exception 'Nao e permitido excluir sua propria conta'; end if;
 delete from auth.users where id=member_id;
end $$;
revoke all on function public.update_team_member(uuid,text,text),public.delete_team_member(uuid) from public,anon;
grant execute on function public.update_team_member(uuid,text,text),public.delete_team_member(uuid) to authenticated;

-- Clients can register original files only; do not allow forged references to result objects.
create or replace function public.vx_can_register_original(p_project uuid,p_url text,p_result boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select public.vx_apk_operator() or (not p_result and exists(
  select 1 from public.vx_projects p join public.profiles a on a.id=auth.uid() and a.is_active
  where p.id=p_project and a.role='client' and a.client_id=p.client_id
  and (a.client_role is null or a.client_role='projetista')
  and (p_url like 'r2://vx-projects/'||p.client_id::text||'/'||p.id::text||'/source-%'
    or p_url like p.client_id::text||'/'||p.id::text||'/%')
  and lower(p_url) not like '%.apk'
 ))
$$;
revoke all on function public.vx_can_register_original(uuid,text,boolean) from public,anon;
grant execute on function public.vx_can_register_original(uuid,text,boolean) to authenticated;
create policy vx_ops_project_file_insert_guard on public.vx_project_files as restrictive for insert to authenticated
with check(public.vx_can_register_original(project_id,file_url,is_result));
create policy vx_ops_project_file_update_guard on public.vx_project_files as restrictive for update to authenticated
using(public.vx_apk_operator()) with check(public.vx_apk_operator());
create policy vx_ops_project_file_delete_guard on public.vx_project_files as restrictive for delete to authenticated
using(public.vx_ops_admin());
-- Do not let direct updates repoint a managed APK to a different object or tenant.
create or replace function public.vx_protect_apk_reference() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.is_result and exists(select 1 from public.vx_apk_releases r where r.file_id=old.id)) and
 (new.file_url is distinct from old.file_url or new.project_id is distinct from old.project_id or new.is_result is distinct from old.is_result or new.id is distinct from old.id) then
  raise exception 'Registre uma nova entrega para alterar o APK';
 end if;
 return new;
end $$;
revoke all on function public.vx_protect_apk_reference() from public,anon,authenticated;
create trigger vx_protect_apk_reference before update on public.vx_project_files for each row execute function public.vx_protect_apk_reference();
commit;

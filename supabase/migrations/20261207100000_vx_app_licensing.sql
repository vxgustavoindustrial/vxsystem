-- Product-scoped API for the native VX application. Requires the operational modules migration.
begin;
create or replace function public.vx_activate_app_license(p_key text,p_device text,p_label text,p_product text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.vx_licenses%rowtype;
begin
 if auth.uid() is null or length(coalesce(p_key,''))<>67 or length(coalesce(p_product,'')) not between 1 and 120 then
  raise exception 'Licenca indisponivel';
 end if;
 select a.* into l from public.vx_licenses a join public.vx_license_secrets s on s.license_id=a.id
 where s.key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex') for update of a;
 if not found or l.product<>p_product or not public.vx_ops_client(l.client_id,false) then
  raise exception 'Licenca indisponivel';
 end if;
 return public.vx_activate_license(p_key,p_device,p_label);
end $$;

create or replace function public.vx_validate_app_license(p_device_id uuid,p_device text,p_product text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(length(p_product) between 1 and 120,false) and
 coalesce(length(p_device) between 16 and 256,false) and
 exists(select 1 from public.vx_license_devices d join public.vx_licenses l on l.id=d.license_id
 where d.id=p_device_id and l.product=p_product and d.device_hash=encode(sha256(convert_to(p_device,'UTF8')),'hex')
 and d.revoked_at is null and l.status='active' and current_date between l.starts_on and l.expires_on
 and public.vx_ops_client(l.client_id,false))
$$;
revoke all on function public.vx_activate_app_license(text,text,text,text),public.vx_validate_app_license(uuid,text,text) from public,anon;
grant execute on function public.vx_activate_app_license(text,text,text,text),public.vx_validate_app_license(uuid,text,text) to authenticated;
commit;

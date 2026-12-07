-- APK catalog and distribution. Existing deliveries retain legacy access until configured.
begin;
create or replace function public.vx_apk_operator()
returns boolean language sql stable security definer set search_path='' as $$
 select public.vx_ops_admin() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','member') and p.vx_role='programador')
$$;
revoke all on function public.vx_apk_operator() from public,anon;
grant execute on function public.vx_apk_operator() to authenticated;

create table public.vx_apk_releases(
 file_id uuid primary key references public.vx_project_files(id) on delete cascade,
 product text check(product is null or length(trim(product)) between 1 and 120),
 version text check(version is null or length(trim(version)) between 1 and 80),
 status text not null check(status in ('legacy','draft','published','restricted')),
 updated_at timestamptz not null default now(),
 updated_by uuid,
 check(status<>'published' or (product is not null and version is not null))
);
create table public.vx_apk_download_events(
 id uuid primary key default gen_random_uuid(),
 file_id uuid not null references public.vx_apk_releases(file_id) on delete cascade,
 actor_id uuid not null, client_id uuid not null references public.clients(id),
 created_at timestamptz not null default now()
);
create index vx_apk_download_events_file_idx on public.vx_apk_download_events(file_id,created_at desc);
alter table public.vx_apk_releases enable row level security;
alter table public.vx_apk_download_events enable row level security;
revoke all on public.vx_apk_releases,public.vx_apk_download_events from public,anon,authenticated;
grant select on public.vx_apk_releases,public.vx_apk_download_events to authenticated;
grant select on public.vx_apk_releases to service_role;
grant insert on public.vx_apk_download_events to service_role;
create policy vx_apk_operator_read on public.vx_apk_releases for select to authenticated using(public.vx_apk_operator());
create policy vx_apk_events_read on public.vx_apk_download_events for select to authenticated using(public.vx_ops_admin());

-- All existing APK references are inventoried without changing their files.
insert into public.vx_apk_releases(file_id,status)
select id,'legacy' from public.vx_project_files
where is_result and (lower(coalesce(file_type,'')) in ('apk','application/vnd.android.package-archive') or lower(coalesce(file_name,'')) like '%.apk' or lower(coalesce(file_url,'')) like '%.apk')
on conflict do nothing;
create or replace function public.vx_register_apk() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.is_result and (lower(coalesce(new.file_type,'')) in ('apk','application/vnd.android.package-archive') or lower(coalesce(new.file_name,'')) like '%.apk' or lower(coalesce(new.file_url,'')) like '%.apk') then
  insert into public.vx_apk_releases(file_id,status) values(new.id,'draft') on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function public.vx_register_apk() from public,anon,authenticated;
create trigger vx_register_apk after insert or update of is_result,file_type,file_name,file_url on public.vx_project_files for each row execute function public.vx_register_apk();

-- Only administrators can change distribution. Product must already exist for the same customer.
create or replace function public.vx_configure_apk(p_file uuid,p_product text,p_version text,p_status text)
returns void language plpgsql security definer set search_path='' as $$
declare c uuid; f_url text; proj uuid; old_status text;
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 select p.client_id,f.file_url,p.id,r.status into c,f_url,proj,old_status
 from public.vx_apk_releases r join public.vx_project_files f on f.id=r.file_id join public.vx_projects p on p.id=f.project_id
 where r.file_id=p_file and f.is_result for update of r;
 if not found then raise exception 'APK indisponivel'; end if;
 if p_status not in ('draft','published','restricted') then raise exception 'Status invalido'; end if;
 if f_url not like ('r2://vx-projects/'||c::text||'/'||proj::text||'/%.apk') then raise exception 'Reenvie o APK no R2 privado'; end if;
 if p_status='published' and not exists(select 1 from public.vx_licenses l where l.client_id=c and l.product=trim(p_product)) then
  raise exception 'Publicacao exige R2 privado e produto cadastrado para a empresa';
 end if;
 update public.vx_apk_releases set product=nullif(trim(p_product),''),version=nullif(trim(p_version),''),status=p_status,updated_at=now(),updated_by=auth.uid() where file_id=p_file;
end $$;
revoke all on function public.vx_configure_apk(uuid,text,text,text) from public,anon;
grant execute on function public.vx_configure_apk(uuid,text,text,text) to authenticated;

-- Authorization is evaluated on each request; no cached frontend entitlement.
create or replace function public.vx_can_download_project_file(p_file uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.vx_project_files f join public.vx_projects p on p.id=f.project_id
  join public.profiles a on a.id=auth.uid() and a.is_active
  left join public.vx_apk_releases r on r.file_id=f.id
  where f.id=p_file and (
   public.vx_apk_operator() or
   (a.role='client' and a.client_id=p.client_id and (
    (not f.is_result and (a.client_role is null or a.client_role='projetista'))
    or (f.is_result and p.status='completed' and a.client_role is null and (
     (r.file_id is null and lower(coalesce(f.file_type,'')) not in ('apk','application/vnd.android.package-archive') and lower(coalesce(f.file_name,'')) not like '%.apk' and lower(coalesce(f.file_url,'')) not like '%.apk')
     or r.status='legacy'
     or (r.status='published' and exists(select 1 from public.vx_licenses l where l.client_id=p.client_id and l.product=r.product and l.status='active' and current_date between l.starts_on and l.expires_on))
    ))
   ))
  )
 )
$$;
revoke all on function public.vx_can_download_project_file(uuid) from public,anon;
grant execute on function public.vx_can_download_project_file(uuid) to authenticated;

-- Restrict direct Supabase storage reads of managed APKs (including old permissive policies).
-- R2 links are issued by Edge Function only; external/public copies cannot be revoked here.
create or replace function public.vx_allow_direct_project_storage(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.vx_apk_operator() or not exists(
  select 1 from public.vx_project_files f join public.vx_apk_releases r on r.file_id=f.id
  where r.status<>'legacy' and (f.file_url=p_name or right(f.file_url,length(p_name)+1)='/'||p_name)
 )
$$;
revoke all on function public.vx_allow_direct_project_storage(text) from public,anon;
grant execute on function public.vx_allow_direct_project_storage(text) to authenticated;
create policy vx_apk_restrict_direct_storage on storage.objects as restrictive for select to authenticated
using(bucket_id<>'vx-projects' or public.vx_allow_direct_project_storage(name));
commit;

-- VX operational modules: additive migration, no existing records removed.
begin;
create or replace function public.vx_ops_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('admin','member') and (p.vx_role='admin' or (p.role='admin' and p.vx_role is null))) $$;
create or replace function public.vx_ops_finance()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.vx_ops_admin() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('admin','member') and p.vx_role='financeiro') $$;
create or replace function public.vx_ops_client(p_client uuid, p_financial boolean default false)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role='client' and p.client_id=p_client and (p.client_role is null or (p_financial and p.client_role='financeiro') or (not p_financial and p.client_role='projetista'))) $$;
revoke all on function public.vx_ops_admin(), public.vx_ops_finance(), public.vx_ops_client(uuid,boolean) from public, anon;
grant execute on function public.vx_ops_admin(), public.vx_ops_finance(), public.vx_ops_client(uuid,boolean) to authenticated;

create table public.vx_licenses (
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id),
 product text not null check(length(trim(product)) between 1 and 120),
 key_hint text not null, status text not null default 'active' check(status in ('active','suspended','revoked')),
 starts_on date not null default current_date, expires_on date not null, device_limit integer not null default 1 check(device_limit between 1 and 1000),
 created_at timestamptz not null default now(), check(expires_on>=starts_on)
);
create table public.vx_license_secrets (
 license_id uuid primary key references public.vx_licenses(id), key_hash text not null unique
);
create table public.vx_license_devices (
 id uuid primary key default gen_random_uuid(), license_id uuid not null references public.vx_licenses(id),
 device_hash text not null, label text not null check(length(label) between 1 and 120),
 activated_at timestamptz not null default now(), revoked_at timestamptz
);
create unique index vx_license_device_active on public.vx_license_devices(license_id,device_hash) where revoked_at is null;
create table public.vx_license_events (
 id uuid primary key default gen_random_uuid(), license_id uuid not null references public.vx_licenses(id),
 action text not null, actor_id uuid, created_at timestamptz not null default now()
);
create index vx_licenses_client_idx on public.vx_licenses(client_id);
create index vx_license_events_idx on public.vx_license_events(license_id,created_at desc);
alter table public.vx_licenses enable row level security;
alter table public.vx_license_secrets enable row level security;
alter table public.vx_license_devices enable row level security;
alter table public.vx_license_events enable row level security;
revoke all on public.vx_licenses,public.vx_license_secrets,public.vx_license_devices,public.vx_license_events from anon,authenticated;
grant select on public.vx_licenses,public.vx_license_events to authenticated;
grant select(id,license_id,label,activated_at,revoked_at) on public.vx_license_devices to authenticated;
create policy vx_license_read on public.vx_licenses for select to authenticated using(public.vx_ops_admin() or public.vx_ops_client(client_id,false));
create policy vx_license_devices_read on public.vx_license_devices for select to authenticated using(exists(select 1 from public.vx_licenses l where l.id=license_id));
create policy vx_license_events_read on public.vx_license_events for select to authenticated using(public.vx_ops_admin());

create or replace function public.vx_create_license(p_client uuid,p_product text,p_start date,p_end date,p_limit integer)
returns text language plpgsql security definer set search_path='' as $$
declare v_key text; v_id uuid;
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 v_key := 'VX-' || replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
 insert into public.vx_licenses(client_id,product,key_hint,starts_on,expires_on,device_limit)
 values(p_client,trim(p_product),right(v_key,8),p_start,p_end,p_limit) returning id into v_id;
 insert into public.vx_license_secrets values(v_id,encode(sha256(convert_to(v_key,'UTF8')),'hex'));
 insert into public.vx_license_events(license_id,action,actor_id) values(v_id,'created',auth.uid());
 return v_key;
end $$;
create or replace function public.vx_change_license(p_id uuid,p_action text,p_end date default null)
returns void language plpgsql security definer set search_path='' as $$
declare l public.vx_licenses%rowtype;
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 select * into l from public.vx_licenses where id=p_id for update;
 if not found or l.status='revoked' then raise exception 'Licenca indisponivel'; end if;
 if p_action='renew' then
  if p_end is null or p_end<=l.expires_on then raise exception 'Nova validade deve ser posterior'; end if;
  update public.vx_licenses set expires_on=p_end where id=p_id;
 elsif p_action in ('active','suspended','revoked') then
  update public.vx_licenses set status=p_action where id=p_id;
  if p_action='revoked' then update public.vx_license_devices set revoked_at=now() where license_id=p_id and revoked_at is null; end if;
 else raise exception 'Acao invalida'; end if;
 insert into public.vx_license_events(license_id,action,actor_id) values(p_id,p_action,auth.uid());
end $$;
create or replace function public.vx_activate_license(p_key text,p_device text,p_label text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.vx_licenses%rowtype; v_hash text; v_device uuid;
begin
 if auth.uid() is null or length(coalesce(p_key,''))<>67 or length(coalesce(p_device,'')) not between 16 and 256 then raise exception 'Dados invalidos'; end if;
 select a.* into l from public.vx_licenses a join public.vx_license_secrets s on s.license_id=a.id where s.key_hash=encode(sha256(convert_to(p_key,'UTF8')),'hex') for update of a;
 if not found or not public.vx_ops_client(l.client_id,false) or l.status<>'active' or current_date not between l.starts_on and l.expires_on then raise exception 'Licenca indisponivel'; end if;
 v_hash:=encode(sha256(convert_to(p_device,'UTF8')),'hex');
 select id into v_device from public.vx_license_devices where license_id=l.id and device_hash=v_hash and revoked_at is null;
 if found then return v_device; end if;
 if (select count(*) from public.vx_license_devices where license_id=l.id and revoked_at is null)>=l.device_limit then raise exception 'Limite de dispositivos atingido'; end if;
 insert into public.vx_license_devices(license_id,device_hash,label) values(l.id,v_hash,trim(p_label)) returning id into v_device;
 insert into public.vx_license_events(license_id,action,actor_id) values(l.id,'device_activated',auth.uid());
 return v_device;
end $$;
create or replace function public.vx_validate_license(p_device_id uuid,p_device text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vx_license_devices d join public.vx_licenses l on l.id=d.license_id
 where d.id=p_device_id and d.device_hash=encode(sha256(convert_to(p_device,'UTF8')),'hex') and d.revoked_at is null and l.status='active' and current_date between l.starts_on and l.expires_on and public.vx_ops_client(l.client_id,false))
$$;
create or replace function public.vx_revoke_device(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_license uuid;
begin
 if not public.vx_ops_admin() then raise exception 'Acesso negado'; end if;
 update public.vx_license_devices set revoked_at=now() where id=p_id and revoked_at is null returning license_id into v_license;
 if not found then raise exception 'Dispositivo indisponivel'; end if;
 insert into public.vx_license_events(license_id,action,actor_id) values(v_license,'device_revoked',auth.uid());
end $$;
revoke all on function public.vx_create_license(uuid,text,date,date,integer), public.vx_change_license(uuid,text,date), public.vx_activate_license(text,text,text), public.vx_validate_license(uuid,text), public.vx_revoke_device(uuid) from public,anon;
grant execute on function public.vx_create_license(uuid,text,date,date,integer), public.vx_change_license(uuid,text,date), public.vx_activate_license(text,text,text), public.vx_validate_license(uuid,text), public.vx_revoke_device(uuid) to authenticated;

-- Manual boleto metadata and explicit in-app reminder; no bank transactions.
alter table public.financial_invoices add column if not exists boleto_line text;
alter table public.financial_invoices add constraint vx_boleto_line_format check(boleto_line is null or boleto_line ~ '^[0-9]{47,48}$');
create table public.vx_billing_reminders (
 invoice_id uuid not null references public.financial_invoices(id) on delete cascade,
 reminder_day date not null default current_date, actor_id uuid, created_at timestamptz default now(),
 primary key(invoice_id,reminder_day)
);
alter table public.vx_billing_reminders enable row level security;
revoke all on public.vx_billing_reminders from anon,authenticated;
create or replace function public.vx_send_invoice_reminder(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare i public.financial_invoices%rowtype;
begin
 if not public.vx_ops_finance() then raise exception 'Acesso negado'; end if;
 select * into i from public.financial_invoices where id=p_id;
 if not found or i.status::text not in ('pending','overdue') then raise exception 'Fatura nao elegivel'; end if;
 insert into public.vx_billing_reminders(invoice_id,actor_id) values(p_id,auth.uid()) on conflict do nothing;
 if not found then return false; end if;
 insert into public.notifications(user_id,client_id,type,title,body,link)
 select p.id,i.client_id,'financial','Lembrete de boleto',coalesce(i.title,'Fatura VX') || ' - vencimento: ' || i.due_date::text,'/client/financial'
 from public.profiles p where p.client_id=i.client_id and p.role='client' and p.is_active=true and (p.client_role is null or p.client_role='financeiro');
 if not found then raise exception 'Nenhum destinatario financeiro ativo'; end if;
 return true;
end $$;
revoke all on function public.vx_send_invoice_reminder(uuid) from public,anon;
grant execute on function public.vx_send_invoice_reminder(uuid) to authenticated;

-- Private contracts isolated from the legacy documents bucket.
create table public.vx_contracts (
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id),
 title text not null check(length(trim(title)) between 1 and 180), kind text not null check(kind in ('service','license','nda','amendment')),
 starts_on date, expires_on date, status text not null default 'draft' check(status in ('draft','active','closed')),
 file_path text not null unique, created_at timestamptz not null default now(),
 check(expires_on is null or starts_on is null or expires_on>=starts_on), check(split_part(file_path,'/',1)=client_id::text)
);
alter table public.vx_contracts enable row level security;
revoke all on public.vx_contracts from anon,authenticated;
grant select,insert on public.vx_contracts to authenticated;
grant update(status) on public.vx_contracts to authenticated;
create policy vx_contract_read on public.vx_contracts for select to authenticated using(public.vx_ops_finance() or (status in ('active','closed') and public.vx_ops_client(client_id,true)));
create policy vx_contract_add on public.vx_contracts for insert to authenticated with check(public.vx_ops_finance());
create policy vx_contract_update on public.vx_contracts for update to authenticated using(public.vx_ops_finance()) with check(public.vx_ops_finance());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vx-contracts','vx-contracts',false,52428800,array['application/pdf']) on conflict(id) do nothing;
create policy vx_contract_upload on storage.objects for insert to authenticated with check(bucket_id='vx-contracts' and public.vx_ops_finance());
create policy vx_contract_download on storage.objects for select to authenticated using(bucket_id='vx-contracts' and (public.vx_ops_admin() or exists(select 1 from public.vx_contracts c where c.file_path=name and c.status in ('active','closed') and public.vx_ops_client(c.client_id,true))));
-- Allow cleanup of unregistered uploads, not deletion of signed contracts.
create policy vx_contract_orphan_cleanup on storage.objects for delete to authenticated using(bucket_id='vx-contracts' and public.vx_ops_finance() and not exists(select 1 from public.vx_contracts c where c.file_path=name));

-- Durable state for original-file synchronization; service role updates only.
create table public.vx_drive_jobs (
 file_id uuid primary key references public.vx_project_files(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','processing','synced','failed')),
 attempts integer not null default 0, last_error text, drive_file_id text,
 updated_at timestamptz not null default now()
);
alter table public.vx_drive_jobs enable row level security;
revoke all on public.vx_drive_jobs from anon,authenticated;
grant select on public.vx_drive_jobs to authenticated; grant select,update on public.vx_drive_jobs to service_role;
create policy vx_drive_jobs_read on public.vx_drive_jobs for select to authenticated using(public.vx_ops_admin() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.role in ('admin','member') and p.vx_role='programador'));
create or replace function public.vx_queue_original() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.is_result=false and new.file_url like 'r2://vx-projects/%' then insert into public.vx_drive_jobs(file_id) values(new.id) on conflict do nothing; end if;
 return new;
end $$;
revoke all on function public.vx_queue_original() from public,anon,authenticated;
create trigger vx_queue_original after insert on public.vx_project_files for each row execute function public.vx_queue_original();
insert into public.vx_drive_jobs(file_id) select id from public.vx_project_files where is_result=false and file_url like 'r2://vx-projects/%' on conflict do nothing;
commit;

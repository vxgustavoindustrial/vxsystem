-- SAC: categorias + roteamento por vx_role + bloqueio de exclusao + RPCs seguros
-- Decisoes (plano aprovado):
-- 1. category (CHECK financeiro/administrativo/tecnico) reutiliza RBAC existente
--    (is_admin + auth_vx_role) via helper auth_can_see_support_category.
-- 2. priority removida (coluna dropada; campo sem uso em prod).
-- 3. Exclusao de tickets/mensagens bloqueada (historico preservado):
--    drop de todas as policies de DELETE + policy deny explicita.
-- 4. Ordenacao: created_at desc (mais recente primeiro).
-- 5. RPCs SECURITY DEFINER com validacao de propriedade no SQL, eliminando
--    dependencia de joins RLS-frageis (clients/profiles) que causam
--    'Erro ao carregar seus tickets de suporte.'.

set lock_timeout = '10s';
set statement_timeout = '120s';

-- =============================================================
-- 1. HELPER: auth_can_see_support_category(p_category)
-- Reutiliza RBAC existente (is_admin + auth_vx_role).
-- - Sem vx_role (membros legados) e vx admins: acesso total
-- - vx financeiro: apenas categoria 'financeiro'
-- - vx programador: apenas categoria 'tecnico'
-- - categoria 'administrativo': apenas vx admin / membros legados
-- =============================================================
create or replace function public.auth_can_see_support_category(p_category text)
returns boolean
language sql
stable
set search_path = public
as $$
  select
    public.is_admin()
    and (
      public.auth_vx_role() is null
      or public.auth_vx_role() = 'admin'
      or (p_category = 'financeiro' and public.auth_vx_role() = 'financeiro')
      or (p_category = 'tecnico' and public.auth_vx_role() = 'programador')
    );
$$;

revoke all on function public.auth_can_see_support_category(text) from public;
revoke execute on function public.auth_can_see_support_category(text) from anon;
grant execute on function public.auth_can_see_support_category(text) to authenticated;

-- =============================================================
-- 2. COLUNA category (CHECK financeiro/administrativo/tecnico)
-- =============================================================
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'support_tickets' and column_name = 'category'
  ) then
    alter table public.support_tickets
      add column category text not null default 'administrativo'
      check (category in ('financeiro', 'administrativo', 'tecnico'));
  end if;
end $$;

-- =============================================================
-- 3. DROP priority (campo removido do SAC)
-- =============================================================
alter table public.support_tickets drop column if exists priority;

-- =============================================================
-- 4. BLOQUEIO DE EXCLUSAO (historico preservado)
-- =============================================================
drop policy if exists "DELETE admin" on public.support_tickets;
drop policy if exists support_tickets_delete_admin on public.support_tickets;
drop policy if exists support_tickets_admin_delete on public.support_tickets;
drop policy if exists support_tickets_delete_all on public.support_tickets;

drop policy if exists "DELETE admin" on public.support_messages;
drop policy if exists support_messages_delete_admin on public.support_messages;
drop policy if exists support_messages_admin_delete on public.support_messages;

create policy support_tickets_no_delete on public.support_tickets
  for delete to authenticated using (false);

create policy support_messages_no_delete on public.support_messages
  for delete to authenticated using (false);

-- =============================================================
-- 5. RLS: roteamento por categoria (equipe)
-- =============================================================
drop policy if exists "SELECT admin" on public.support_tickets;
drop policy if exists support_tickets_admin_select on public.support_tickets;
create policy support_tickets_team_select on public.support_tickets
  for select to authenticated
  using (public.auth_can_see_support_category(category));

drop policy if exists "SELECT admin" on public.support_messages;
drop policy if exists support_messages_admin_select on public.support_messages;
create policy support_messages_team_select on public.support_messages
  for select to authenticated
  using (
    public.is_admin()
    and exists (
      select 1 from public.support_tickets ticket
      where ticket.id = support_messages.ticket_id
        and public.auth_can_see_support_category(ticket.category)
    )
  );

-- =============================================================
-- 6. INDICE para ordenacao (mais recente primeiro)
-- =============================================================
drop index if exists support_tickets_created_at_idx;
create index support_tickets_created_at_idx on public.support_tickets (created_at desc);

-- =============================================================
-- 7. RPCs (SECURITY DEFINER, validacao de propriedade no SQL)
-- =============================================================

create or replace function public.get_my_support_tickets()
returns table (
  id uuid, client_id uuid, subject text, status text, category text,
  assigned_to uuid, resolved_at timestamptz, created_at timestamptz, updated_at timestamptz,
  client_name text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.auth_role() <> 'client' then
    raise exception 'Not authorized.';
  end if;

  return query
    select ticket.id, ticket.client_id, ticket.subject, ticket.status, ticket.category,
           ticket.assigned_to, ticket.resolved_at, ticket.created_at, ticket.updated_at,
           client.name
      from public.support_tickets ticket
      left join public.clients client on client.id = ticket.client_id
     where ticket.client_id = public.auth_client_id()
     order by ticket.created_at desc;
end;
$$;

create or replace function public.get_team_support_tickets()
returns table (
  id uuid, client_id uuid, subject text, status text, category text,
  assigned_to uuid, resolved_at timestamptz, created_at timestamptz, updated_at timestamptz,
  client_name text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized.';
  end if;

  return query
    select ticket.id, ticket.client_id, ticket.subject, ticket.status, ticket.category,
           ticket.assigned_to, ticket.resolved_at, ticket.created_at, ticket.updated_at,
           client.name
      from public.support_tickets ticket
      left join public.clients client on client.id = ticket.client_id
     where public.auth_can_see_support_category(ticket.category)
     order by ticket.created_at desc;
end;
$$;

create or replace function public.get_support_ticket(p_ticket_id uuid)
returns table (
  id uuid, client_id uuid, subject text, status text, category text,
  assigned_to uuid, resolved_at timestamptz, created_at timestamptz, updated_at timestamptz,
  client_name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_id uuid;
  v_category text;
begin
  select ticket.client_id, ticket.category into v_client_id, v_category
    from public.support_tickets ticket
   where ticket.id = p_ticket_id;

  if v_client_id is null then
    raise exception 'Ticket not found.';
  end if;

  if not public.is_admin() then
    if v_client_id <> public.auth_client_id() then
      raise exception 'Not authorized.';
    end if;
  elsif not public.auth_can_see_support_category(v_category) then
    raise exception 'Not authorized for this ticket category.';
  end if;

  return query
    select ticket.id, ticket.client_id, ticket.subject, ticket.status, ticket.category,
           ticket.assigned_to, ticket.resolved_at, ticket.created_at, ticket.updated_at,
           client.name
      from public.support_tickets ticket
      left join public.clients client on client.id = ticket.client_id
     where ticket.id = p_ticket_id;
end;
$$;

create or replace function public.get_ticket_messages(p_ticket_id uuid)
returns table (
  id uuid, client_id uuid, ticket_id uuid, sender_id uuid,
  message text, attachment_url text, read_at timestamptz, created_at timestamptz,
  sender_name text, sender_role text, sender_avatar text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_id uuid;
  v_category text;
begin
  select ticket.client_id, ticket.category into v_client_id, v_category
    from public.support_tickets ticket
   where ticket.id = p_ticket_id;

  if v_client_id is null then
    raise exception 'Ticket not found.';
  end if;

  if not public.is_admin() then
    if v_client_id <> public.auth_client_id() then
      raise exception 'Not authorized.';
    end if;
  elsif not public.auth_can_see_support_category(v_category) then
    raise exception 'Not authorized for this ticket category.';
  end if;

  return query
    select msg.id, msg.client_id, msg.ticket_id, msg.sender_id,
           msg.message, msg.attachment_url, msg.read_at, msg.created_at,
           sender.full_name, sender.role, sender.avatar_url
      from public.support_messages msg
      left join public.profiles sender on sender.id = msg.sender_id
     where msg.ticket_id = p_ticket_id
     order by msg.created_at asc;
end;
$$;

-- =============================================================
-- 8. GRANTS (padrao do repositorio: revoke anon + grant authenticated;
--    default privileges do Supabase dao EXECUTE a anon/service_role
--    em funcoes novas, por isso revogar explicitamente de anon)
-- =============================================================
revoke all on function public.get_my_support_tickets() from public;
revoke all on function public.get_team_support_tickets() from public;
revoke all on function public.get_support_ticket(uuid) from public;
revoke all on function public.get_ticket_messages(uuid) from public;

revoke execute on function public.get_my_support_tickets() from anon;
revoke execute on function public.get_team_support_tickets() from anon;
revoke execute on function public.get_support_ticket(uuid) from anon;
revoke execute on function public.get_ticket_messages(uuid) from anon;

grant execute on function public.get_my_support_tickets() to authenticated;
grant execute on function public.get_team_support_tickets() to authenticated;
grant execute on function public.get_support_ticket(uuid) to authenticated;
grant execute on function public.get_ticket_messages(uuid) to authenticated;
-- RPCs de suporte backend: somatorios de mensalidades + dashboard do programador
-- DECISAO (registrada): mensalidades reutilizam financial_invoices (entidade unica).
-- client_subscriptions NAO e duplicada: permanece para MRR (ja possui migration + RLS);
-- os somatorios pagas/em aberto sao derivados de financial_invoices.

set lock_timeout = '10s';
set statement_timeout = '120s';

-- =============================================================
-- 1. get_invoice_summary(p_client_id)
-- Cliente: somatorio apenas das proprias invoices.
-- Equipe (is_admin): filtro opcional por cliente; sem filtro = todas.
-- 'pagas' = status 'paid'; 'em aberto' = tudo exceto paid/cancelled.
-- =============================================================
create or replace function public.get_invoice_summary(p_client_id uuid default null)
returns table (
  total_paid numeric,
  total_open numeric,
  count_paid bigint,
  count_open bigint,
  total_all numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_id uuid;
begin
  if public.is_admin() then
    v_client_id := p_client_id;
  else
    v_client_id := public.auth_client_id();
    if v_client_id is null then
      raise exception 'Not authorized.';
    end if;
  end if;

  return query
    select
      coalesce(sum(invoice.amount) filter (where invoice.status = 'paid'), 0)::numeric,
      coalesce(sum(invoice.amount) filter (where invoice.status not in ('paid', 'cancelled')), 0)::numeric,
      count(*) filter (where invoice.status = 'paid'),
      count(*) filter (where invoice.status not in ('paid', 'cancelled')),
      coalesce(sum(invoice.amount), 0)::numeric
    from public.financial_invoices invoice
    where (v_client_id is null or invoice.client_id = v_client_id);
end;
$$;

-- =============================================================
-- 2. get_programador_dashboard()
-- Notificacoes (do proprio usuario) + Projetos VX finalizados (status 'completed').
-- Acesso: equipe (is_admin) com vx_role programador/admin ou legado (null).
-- =============================================================
create or replace function public.get_programador_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not (public.is_admin() and (public.auth_vx_role() is null or public.auth_vx_role() in ('admin', 'programador'))) then
    raise exception 'Not authorized.';
  end if;

  select jsonb_build_object(
    'unread_count', (
      select count(*)::int
        from public.notifications notification
       where notification.user_id = auth.uid()
         and notification.read_at is null
    ),
    'notifications', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', notification.id,
          'title', notification.title,
          'body', notification.body,
          'type', notification.type,
          'link', notification.link,
          'read_at', notification.read_at,
          'created_at', notification.created_at
        ) order by notification.created_at desc
      )
        from public.notifications notification
       where notification.user_id = auth.uid()
       limit 10
    ), '[]'::jsonb),
    'completed_count', (
      select count(*)::int
        from public.vx_projects project
       where project.status = 'completed'
    ),
    'completed_projects', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', project.id,
          'client_id', project.client_id,
          'title', project.title,
          'status', project.status,
          'updated_at', project.updated_at,
          'client_name', client.name
        ) order by project.updated_at desc
      )
        from public.vx_projects project
        left join public.clients client on client.id = project.client_id
       where project.status = 'completed'
       limit 10
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- =============================================================
-- 3. GRANTS (padrao do repositorio: revoke anon + grant authenticated;
--    default privileges do Supabase dao EXECUTE a anon/service_role
--    em funcoes novas, por isso revogar explicitamente de anon)
-- =============================================================
revoke all on function public.get_invoice_summary(uuid) from public;
revoke all on function public.get_programador_dashboard() from public;

revoke execute on function public.get_invoice_summary(uuid) from anon;
revoke execute on function public.get_programador_dashboard() from anon;

grant execute on function public.get_invoice_summary(uuid) to authenticated;
grant execute on function public.get_programador_dashboard() to authenticated;
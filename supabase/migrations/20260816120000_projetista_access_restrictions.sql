-- Restricoes de acesso do projetista (backend) + restauracao de SELECT de clientes comuns
-- Escopo (plano aprovado): projetista NAO acessa biblioteca/resultados, documents e
-- processamento/instalacao via API/RLS. Upload (envio) permanece permitido (funcao do perfil).
-- A client_roles dropou vx_projects_client_select sem recriar: restaurado aqui para
-- clientes padrao (sem client_role), mantendo projetista fora (tem politica propria).
-- Helpers SECURITY DEFINER evitam RLS-dentro-de-RLS (subqueries em policies ficam
-- sujeitas ao RLS da tabela referenciada na visao do chamador).

set lock_timeout = '10s';
set statement_timeout = '120s';

-- =============================================================
-- 0. HELPERS SECURITY DEFINER (bypass RLS interno)
-- =============================================================
create or replace function public.auth_client_owns_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.vx_projects project
    where project.id = p_project_id
      and project.client_id = public.auth_client_id()
  );
$$;

create or replace function public.auth_can_read_vx_storage_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.vx_projects project
      join public.vx_project_files project_file on project_file.project_id = project.id
     where project.client_id = public.auth_client_id()
       and p_name like 'vx-projects/' || project.client_id::text || '/' || project.id::text || '/%'
       and project_file.file_url = p_name
       and project_file.is_result = false
  );
$$;

revoke all on function public.auth_client_owns_project(uuid) from public;
revoke all on function public.auth_can_read_vx_storage_object(text) from public;
revoke execute on function public.auth_client_owns_project(uuid) from anon;
revoke execute on function public.auth_can_read_vx_storage_object(text) from anon;

grant execute on function public.auth_client_owns_project(uuid) to authenticated;
grant execute on function public.auth_can_read_vx_storage_object(text) to authenticated;

-- =============================================================
-- 1. documents: projetista nao pode SELECT
-- =============================================================
drop policy if exists "SELECT client" on public.documents;
drop policy if exists documents_client_select on public.documents;
create policy documents_client_select on public.documents
  for select to authenticated
  using (
    client_id = public.auth_client_id()
    and public.auth_client_role() is distinct from 'projetista'
  );

-- =============================================================
-- 2. vx_project_files: projetista nao ve arquivos de resultado (biblioteca)
-- =============================================================
drop policy if exists vx_project_files_projetista_select on public.vx_project_files;
create policy vx_project_files_projetista_select on public.vx_project_files
  for select to authenticated
  using (
    public.auth_is_projetista()
    and is_result = false
    and public.auth_client_owns_project(project_id)
  );

-- Cliente padrao (sem client_role): ve arquivos do proprio cliente (inclui resultados)
drop policy if exists vx_project_files_client_select on public.vx_project_files;
create policy vx_project_files_client_select on public.vx_project_files
  for select to authenticated
  using (
    public.auth_role() = 'client'
    and public.auth_client_role() is distinct from 'projetista'
    and public.auth_client_owns_project(project_id)
  );

-- =============================================================
-- 3. vx_projects: restaura SELECT para clientes padrao (dropado em client_roles)
-- =============================================================
drop policy if exists vx_projects_client_select on public.vx_projects;
create policy vx_projects_client_select on public.vx_projects
  for select to authenticated
  using (
    public.auth_role() = 'client'
    and public.auth_client_role() is distinct from 'projetista'
    and client_id = public.auth_client_id()
  );

-- =============================================================
-- 4. storage vx-projects: projetista nao baixa arquivos de resultado
-- =============================================================
drop policy if exists vx_projects_storage_projetista_select on storage.objects;
create policy vx_projects_storage_projetista_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vx-projects'
    and public.auth_is_projetista()
    and public.auth_can_read_vx_storage_object(name)
  );
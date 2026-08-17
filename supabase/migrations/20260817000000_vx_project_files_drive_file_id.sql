-- drive_file_id: rastreio do arquivo publicado na biblioteca do Google Drive
alter table public.vx_project_files
  add column if not exists drive_file_id text;

comment on column public.vx_project_files.drive_file_id is
  'ID do arquivo no Google Drive (biblioteca do cliente) quando sincronizado via drive-manager.';
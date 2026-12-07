# Biblioteca VX — catálogo e distribuição de APKs

## Entrega
A rota /admin/library existente ganhou o painel Gerenciamento de APKs por projeto. Não há duplicação dos arquivos no Supabase: vx_project_files continua sendo a referência, com os novos arquivos no R2 privado.
A migração 20261207110000_vx_apk_catalog.sql inventaria os APKs já cadastrados como legado; novos registros de entrega APK são criados como rascunho. O administrador define o produto (exatamente o nome do produto na licença da empresa), a versão e o status. O programador mantém o envio e a consulta técnica, mas não pode publicar/restringir via RPC. Cada versão é uma nova entrega; a versão anterior deve ser restringida explicitamente se não puder continuar disponível. O status técnico do projeto continua separado da disponibilidade do APK.

## Regras
- Legado: conserva acesso anterior de clientes padrão da própria empresa a projeto finalizado, sem exigir licença. Não equivale a distribuição protegida por licença. Links externos não podem ser convertidos em publicação gerenciada; reenvie o arquivo no R2.
- Rascunho/restrito: sem download de cliente no portal.
- Publicado: cliente padrão ativo da mesma empresa, projeto finalizado e pelo menos uma licença ativa/vigente para o produto. Não exige dispositivo previamente ativado, pois a instalação ocorre depois do download.
- Administrador/programador autorizado pode baixar para operação. Financeiro e projetista não baixam resultados APK.
- A função create-r2-download-url verifica a referência e o caminho do objeto, chama vx_can_download_project_file com o JWT real do usuário e só então gera URL assinada de 300 segundos. O portal solicita a URL no clique e não pré-carrega links.
- Histórico de emissão de links: vx_apk_download_events, consultável pelo administrador. Não comprova transferência concluída, instalação ou execução.
- Restrição adicional de leitura direta no Supabase Storage; zip-files aceita apenas referências de originais cadastrados e operadores autorizados, sem URLs externas.
- A nova publicação não exporta automaticamente APKs gerenciados para o Google Drive compartilhado; drive-manager aceita exportação de entregas APK somente quando seu status é legado. Não remove nem altera cópias já existentes. Verificar com a VX como o outro sistema consome o Drive antes de habilitar distribuição gerenciada em produção.
- Uma URL já emitida pode continuar válida até expirar; links anteriores à migração podem ter a validade antiga de 6h. O R2 precisa permanecer privado, sem domínio público que contorne a função. Verificar isso no ambiente real.
- APK já baixado, instalado ou compartilhado não é bloqueado por este módulo. Para isso, integrar o aplicativo original conforme integrations/android-licensing/README.md.

## Validação e rollout
Build TypeScript/Vite aprovado; sintaxe das quatro Edge Functions verificadas por parser TypeScript; migrações e regras testadas com PGlite em esquema simulado (docs/vx-apk-catalog-test.mjs, requer as três migrações operacionais como argumentos na ordem).
Não há teste real de download R2, Drive, RLS do schema completo, APK ou interface autenticada; nenhuma alteração remota de produção executada.
Em homologação: verificar schema, RLS e bucket privado, preparar backup e aplicar 20261207090000, 20261207100000, 20261207110000 em ordem. Publicar create-r2-download-url, create-r2-upload-url, drive-manager, zip-files e frontend de forma coordenada. Testar envio, cadastro, publicação, autorização, restrição, logs, links expirados e perfis. Verificar inventário de cópias existentes no Drive e estratégia de acesso do consumidor externo. Só então liberar produção. Não fazer push isolado do frontend antes do backend.

## Publicação 07/12/2026
- Migrações 20261207090000, 20261207100000, 20261207110000 e 20261207120000 aplicadas em produção após preflight transacional com rollback. A última protege perfis e referências de APK contra alterações indevidas.
- Histórico de migrações antigo divergente: aplicação dirigida apenas aos quatro arquivos novos, com registro em schema_migrations, sem reaplicar os antigos.
- Edge Functions create-r2-download-url, create-r2-upload-url, drive-manager e zip-files publicadas com verificação JWT.
- Preservados 11 registros de arquivos e 1 fatura; inventariados 2 APKs legados e 9 originais na fila.
- Segredos Google Drive ausentes: GOOGLE_DRIVE_SERVICE_ACCOUNT e GOOGLE_DRIVE_LIBRARY_FOLDER_ID. Transferências ainda dependem dessa configuração e teste real. Não foi alterado nenhum arquivo armazenado nem emitida cobrança.

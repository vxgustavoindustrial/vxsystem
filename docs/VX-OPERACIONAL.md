# VX Industrial — Módulos operacionais (fase inicial)
## Entrega local
- Migração: supabase/migrations/20261207090000_vx_operational_modules.sql (aditiva, sem remoção de registros existentes).
- Licenças: /admin/licenses e /client/licenses. Emissão de chave de uso único na visualização, hash SHA-256 no servidor, limite de dispositivos, validade, renovação, suspensão, revogação e histórico.
- Financeiro existente: inclusão opcional de linha digitável de boleto bancário real, cópia no portal e botão Cobrar (notificação no portal, uma vez por fatura/dia). Mantém baixa manual existente.
- Drive: /admin/drive; trigger enfileira arquivos originais R2 existentes e novos. Admin/programador pode iniciar/repetir transferência individual. O R2 é preservado. Identificadores estáveis de cliente, projeto e arquivo reduzem colisões. Transferência até 100 MB por solicitação; arquivos maiores permanecem no R2 e requerem worker próprio.
- Contratos: /admin/contracts e /client/contracts. PDF privado de até 50 MB, tipo, vigência, status e visibilidade. Financeiro interno pode cadastrar/alterar status, sem download; administrador e cliente autorizado podem baixar conforme política. Rascunhos não aparecem no portal. Documentos antigos permanecem no módulo existente.
- Segurança: funções com autorização no banco, RLS, perfis ativos, chaves armazenadas como hashes, IDs de dispositivo armazenados como hashes; nenhuma suspensão automática por inadimplência.

## Integração do aplicativo VX (ainda não instalada no APK)
O APK precisa implementar autenticação do usuário autorizado do cliente via Supabase (sem service role ou segredo de backend embarcado), fornecer um identificador de instalação estável e chamar:
- RPC vx_activate_license(p_key, p_device, p_label): retorna UUID do registro de dispositivo; repetir a mesma chave/identificador não consome uma nova vaga.
- RPC vx_validate_license(p_device_id, p_device): retorna booleano, considerando vínculo, perfil, status, datas e revogação.
- O registro manual no portal é apenas cadastro; não garante que o APK valide ou bloqueie o acesso. O fabricante do software precisa definir identidade de dispositivo, autenticação, frequência de validação, política offline e proteção contra cópia/alteração. Não publicar como DRM concluído.

## Pendências por prioridade
1. Integrar e testar APK real, definir planos, regras comerciais e procedimento de entrega segura de chave. Solicitações/renovação em autoatendimento não incluídas.
2. Identificar banco/provedor financeiro e ambiente de teste; implementar emissão/segunda via, recorrência, webhook autenticado, conciliação, idempotência e régua programada. O botão Cobrar atual apenas notifica no portal; não emite ou movimenta valores. Não vincular suspensão a atrasos sem política aprovada e teste.
3. Testar Drive real com credenciais já configuradas, Shared Drive e permissões; integrar worker programado para processar fila, arquivos grandes, retomada por chunks, backoff e monitoramento. Transferência individual atual usa fluxo resumable em uma requisição. Não remover R2 nem mover pastas existentes. A publicação APK passa a enviar a nova versão antes de arquivar as anteriores; validar concorrência e integração consumidora.
4. Migrar/associar contratos já presentes em documents após inventário e aprovação. Versionamento formal, alertas de vencimento e ligação contratual com licenças e mensalidades não implementados.
5. Validar integrações ponta a ponta e regras por perfil em ambiente de homologação; testar concorrência, estados de falha e recuperação. Automação por cron não habilitada.

## Validação e publicação
- Build frontend: executar npm run build.
- Teste da migração em PGlite com esquema mínimo simulado: arquivo docs/vx-operational-migration-test.mjs, não representa schema completo da produção. Para reproduzir, instalar @electric-sql/pglite num diretório temporário, copiar o teste para lá e executar node test.mjs <caminho da migração>.
- Verificar a migração contra o schema efetivo do Supabase, com backup e homologação; aplicar somente após validar a lista de migrações pendentes.
- Publicar a Edge Function drive-manager após a migração; verificar credenciais sem expô-las. Validar upload pequeno em empresa de teste, retry e isolamento.
- Somente após o banco e a função estarem prontos, publicar frontend no GitHub/Vercel. Não subir o frontend isoladamente enquanto o schema novo não estiver disponível.
- Nenhum dado real, cobrança bancária, arquivo de produção ou licença de cliente foi alterado nesta entrega.

## Complemento de integração Android
- Ver integrations/android-licensing/README.md para o cliente Java e gate de acesso. A migração 20261207100000_vx_app_licensing.sql vincula a validação ao produto. Teste SQL simulado complementar aprovado (test-app-licensing.mjs). O código-fonte do APK real não foi localizado; não houve compilação Android ou deploy.

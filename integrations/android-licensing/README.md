# Integração de licenciamento — Android / VX Industrial

## Estado
Código de referência Java para Android API 23+; não é um APK, AAR ou plugin Unity compilado. O repositório local contém apenas o portal web, e não foi localizado o código-fonte do aplicativo que executa as experiências VR. Não há SDK Android/JDK de compilação identificado neste ambiente. Nenhum APK existente foi modificado, assinado ou publicado.

## Arquitetura
- O usuário autentica-se pelo fluxo Supabase do aplicativo real. O host fornece o access token válido e renovado, associado a perfil de cliente ativo.
- O aplicativo fixa a origem HTTPS do projeto, a chave pública Supabase (anon/publishable) e o identificador de produto; este deve corresponder exatamente ao campo Software da licença criada no portal. Não embarcar service_role, senha, segredo do R2/Drive ou chave administrativa.
- VxLicenseClient.activate registra a instalação via vx_activate_app_license. O identificador aleatório da instalação e UUID retornado são persistidos com AES-GCM e chave do Android Keystore. A chave comercial não é persistida. O registro não equivale a autorização.
- VxLicenseClient.validate consulta vx_validate_app_license e aceita exclusivamente booleano true. Falhas, credenciais inválidas e dados corrompidos negam acesso.
- VxLicenseGate inicia bloqueado e consulta o servidor em worker, notificando o host na main thread. Consulta a cada 30 segundos após resposta; concessão de acesso em memória expira em 45 segundos. Política proposta: internet obrigatória, sem autorização offline persistente. Reavaliar com a VX antes da produção.
- O backend valida empresa, perfil ativo, produto, status, validade e dispositivo. A checagem de produto não comprova identidade do APK; para proteção mais forte contra aplicativos adulterados, analisar atestação e autorização de conteúdo pelo servidor.

## Integração no aplicativo Android
1. Aplicar em homologação as duas migrações do portal: 20261207090000_vx_operational_modules.sql e 20261207100000_vx_app_licensing.sql. Verificar schema real e RLS. Não publicar frontend isoladamente.
2. Copiar os dois arquivos Java de src/main/java/com/vxindustrial/licensing para o módulo Android existente ou empacotar em biblioteca Android com minSdk >=23. Declarar android.permission.INTERNET no manifesto. Excluir preferências de licença dos backups e transferências Android (ou adaptar política de backup da aplicação). Não substituir configurações de segurança já existentes.
3. Implementar a tela de login e ativação na aplicação real. Obter token Supabase pelo fluxo oficial do host. Construir VxLicenseClient com configuração pública e produto constante. Executar activate em worker, com a chave e o nome do dispositivo; exibir somente mensagens genéricas, sem log de chaves/tokens. Depois iniciar a validação.
4. Antes de abrir cena, renderizar conteúdo ou carregar APK/arquivo protegido, manter interface bloqueada. Criar VxLicenseGate(client, tokenProvider, listener); listener(false) deve fechar/descarregar conteúdo protegido e exibir estado de acesso bloqueado. listener(true) pode habilitar a entrada. Cada operação protegida deve consultar gate.isAllowed(). O controle do host é indispensável; chamar a API sem implementar o bloqueio não protege o conteúdo.
5. Chamar gate.start() ao iniciar/retomar a experiência, gate.stop() ao pausar, trocar conta ou sair; gate.close() ao destruir. Em logout, limpar sessão no host. Desvinculação no portal libera a vaga. Se a reinstalação ou reset do Keystore invalidar a instalação, solicitar desvinculação da anterior ao administrador, sem autorizar automaticamente.
6. Se for Unity, Unreal ou outro framework, implementar o bridge apropriado para o ciclo de vida e bloqueio da engine. Não presumir que o código Android por si só cobre todas as cenas ou processos.
7. Se houver um aplicativo launcher que carrega APKs separados, validar também cada APK executável/proteger a distribuição; controle apenas no launcher não impede execução externa de APK já instalado.
8. Compilar com a toolchain e assinatura legítimas do fabricante. Distribuir atualização de homologação para um dispositivo autorizado. Não descompilar/reassinar APKs de produção.

## Testes obrigatórios no dispositivo
- Ativação com chave válida, chave errada, produto errado, conta de outra empresa, instalação repetida e limite de dispositivos.
- Bloqueio na primeira abertura sem internet; expiração do acesso em memória e encerramento da experiência quando a comunicação falhar.
- Suspensão, revogação, vencimento, logout, mudança de conta e desvinculação; validar que uma nova resposta negativa encerra a experiência.
- Retomada, recriação de Activity, encerramento, reinstalação, backup/restauração e alteração do relógio local.
- Testar APKs já instalados e distribuição: versões anteriores que não chamam a API não serão bloqueadas por esta integração. Definir atualização obrigatória e política de acesso aos conteúdos.
- Nenhum dado real, licença ativa, APK de cliente ou ambiente de produção alterado nesta etapa.

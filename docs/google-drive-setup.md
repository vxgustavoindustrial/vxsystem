# Google Drive — Setup da Integração (Biblioteca de Entregas VX)

Passo a passo manual para habilitar a sincronização de entregas APK com o Google Drive.
Depois deste setup, o fluxo do sistema passa a: publicar o APK no R2, mover entregas
anteriores para `backup/` e subir o novo APK na biblioteca do cliente — e o **outro
sistema** consome os arquivos direto do Drive (pasta compartilhada).

Tempo estimado: 30–40 minutos.

---

## 1. Criar o projeto no Google Cloud

1. Acesse https://console.cloud.google.com → faça login.
2. Clique no seletor de projetos (topo) → **Novo Projeto**.
   - Nome: `vx-biblioteca` (ou outro de sua preferência).
3. Selecione o projeto recém-criado no seletor.

## 2. Ativar a API do Google Drive

1. Menu ☰ → **APIs e serviços** → **Biblioteca** (Library).
2. Pesquise por **Google Drive API** → clique → **Ativar** (Enable).

## 3. Criar a Service Account

1. Menu ☰ → **APIs e serviços** → **Credenciais**.
2. Clique em **Criar credenciais** → **Conta de serviço** (Service Account).
   - Nome: `vx-drive-sync`
   - ID: preenche sozinho (`vx-drive-sync@...`)
   - Clique em **Criar e continuar** (sem atribuir funções) → **Concluído**.
3. Na lista de credenciais, clique na conta `vx-drive-sync@...` para abrir os detalhes.

## 4. Gerar a chave JSON

1. Na página da service account, aba **Chaves** (Keys) → **Adicionar chave** → **Criar nova chave**.
2. Tipo: **JSON** → **Criar**.
3. O navegador baixa um arquivo `*.json` — **guarde com cuidado** (é a credencial da conta).
4. Copie o **conteúdo inteiro** desse arquivo. Ele será usado como segredo no Supabase (passo 7).

## 5. Criar a pasta raiz "Biblioteca VX" no Drive

1. Acesse https://drive.google.com → **Novo** → **Nova pasta** → nomeie como **Biblioteca VX**.
2. Abra a pasta → copie o ID da pasta na URL do navegador:
   - A URL tem o formato `https://drive.google.com/drive/folders/XXXXXXXXXXXX` — o trecho após
     `folders/` é o **ID da pasta** (ex.: `1aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV`).

## 6. Compartilhar as pastas com a Service Account

> O outro sistema só enxerga os arquivos se a pasta de destino for compartilhada com ele.

1. No Drive, clique com o botão direito em **Biblioteca VX** → **Compartilhar**.
2. No campo de pessoas, cole o e-mail da service account:
   `vx-drive-sync@<seu-projeto>.iam.gserviceaccount.com`
3. Permissão: **Editor** → **Enviar/Concluído**.
4. **Repita** o compartilhamento com o e-mail/conta do **outro sistema** que vai consumir os
   arquivos (permissão conforme necessário — geralmente **Leitor**).

> As pastas `Biblioteca - {Cliente}` e `backup/` são criadas automaticamente pelo sistema
> dentro de "Biblioteca VX" na primeira publicação — nada a fazer manualmente.

## 7. Configurar os segredos no Supabase

No painel do Supabase (projeto de produção VX):
**Project Settings → Edge Functions → Secrets**, adicionar:

| Chave | Valor |
|---|---|
| `GOOGLE_DRIVE_SERVICE_ACCOUNT` | Conteúdo **inteiro** do JSON da chave (passo 4) |
| `GOOGLE_DRIVE_LIBRARY_FOLDER_ID` | ID da pasta **Biblioteca VX** (passo 5) |

## 8. Deploy da edge function

Com o CLI do Supabase (na raiz do projeto):

```powershell
supabase functions deploy drive-manager --project-ref ymigpflksxoxyoydjpqi
```

Ou pelo painel: **Edge Functions → Deploy** → enviar `supabase/functions/drive-manager/index.ts`.

## 9. Testar

1. Na tela de **Entrega de Projetos** (admin VX), publique um APK de teste para um cliente.
2. Confira no Drive: deve aparecer `Biblioteca VX/Biblioteca - {Cliente}/<arquivo>.apk`.
3. Publique um segundo APK e confira que o primeiro foi movido para `Biblioteca - {Cliente}/backup/`.

---

## Segurança e custos

- A service account **não tem permissões no Google Cloud** além do Drive compartilhado — não
  adicione funções (roles) a ela.
- O JSON da chave é um **segredo**: nunca envie para Git/GitHub nem cole em documentos.
- A API do Google Drive é **gratuita** (cotas padrão: 1 TB por upload de arquivo único; sem
  custo para este volume de uso).
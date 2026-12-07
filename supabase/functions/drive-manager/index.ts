// drive-manager: sincronizacao de entregas APK para o Google Drive.
// Fluxo de publicacao: (1) garante a pasta 'Biblioteca - {Cliente}' + 'backup/'
// na pasta raiz 'Biblioteca VX'; (2) move APKs anteriores para 'backup/';
// (3) baixa o novo APK do Cloudflare R2 e sobe na biblioteca do cliente.
// O outro sistema consome os arquivos diretamente da pasta compartilhada.
//
// Segredos:
//   GOOGLE_DRIVE_SERVICE_ACCOUNT  (JSON da service account do Google Cloud)
//   GOOGLE_DRIVE_LIBRARY_FOLDER_ID (ID da pasta raiz 'Biblioteca VX' no Drive)
//   R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET_NAME
//
// Acoes (POST, JWT obrigatorio, perfil VX ativo):
//   { action: 'ensure-library', clientId }
//   { action: 'publish-apk', clientId, projectId, apkUrl }
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const GOOGLE_DRIVE_SERVICE_ACCOUNT = Deno.env.get("GOOGLE_DRIVE_SERVICE_ACCOUNT") || "";
const GOOGLE_DRIVE_LIBRARY_FOLDER_ID = Deno.env.get("GOOGLE_DRIVE_LIBRARY_FOLDER_ID") || "";

const R2_ACCESS_KEY_ID = Deno.env.get("R2_ACCESS_KEY_ID") || "";
const R2_SECRET_ACCESS_KEY = Deno.env.get("R2_SECRET_ACCESS_KEY") || "";
const R2_BUCKET_NAME = Deno.env.get("R2_BUCKET_NAME") || "vx-deliveries";
const R2_ACCOUNT_ID = Deno.env.get("R2_ACCOUNT_ID") || "";
const R2_ENDPOINT = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
const R2_FILE_PREFIX = "r2://";

const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3";
const GOOGLE_DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const GOOGLE_OAUTH_URL = "https://oauth2.googleapis.com/token";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const APK_MIME = "application/vnd.android.package-archive";

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// =============================================================
// R2 (SigV4) - download do APK publicado
// =============================================================
const textEncoder = new TextEncoder();

function toHex(bytes: Uint8Array) {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function awsEncode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeObjectKey(key: string) {
  return key.split("/").map(awsEncode).join("/");
}

async function sha256Hex(value: string) {
  const hash = await crypto.subtle.digest("SHA-256", textEncoder.encode(value));
  return toHex(new Uint8Array(hash));
}

async function hmac(key: Uint8Array, value: string) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, textEncoder.encode(value));
  return new Uint8Array(signature);
}

async function getSigningKey(secret: string, dateStamp: string) {
  const kDate = await hmac(textEncoder.encode(`AWS4${secret}`), dateStamp);
  const kRegion = await hmac(kDate, "auto");
  const kService = await hmac(kRegion, "s3");
  return await hmac(kService, "aws4_request");
}

async function createR2SignedUrl(method: "GET" | "PUT", objectKey: string) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const host = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${R2_BUCKET_NAME}/${encodeObjectKey(objectKey)}`;
  const params: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${R2_ACCESS_KEY_ID}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(60 * 60 * 6),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${awsEncode(key)}=${awsEncode(value)}`)
    .join("&");
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = await getSigningKey(R2_SECRET_ACCESS_KEY, dateStamp);
  const signature = toHex(await hmac(signingKey, stringToSign));

  return `${R2_ENDPOINT}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function downloadR2Object(objectKey: string): Promise<ArrayBuffer> {
  const url = await createR2SignedUrl("GET", objectKey);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar arquivo do R2 (HTTP ${res.status}).`);
  return await res.arrayBuffer();
}

// =============================================================
// Google Drive (Service Account)
// =============================================================
function pemToDer(pem: string): Uint8Array {
  const base64 = pem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signJwtRs256(privateKeyPem: string, payload: Record<string, unknown>): Promise<string> {
  const header = { alg: "RS256", typ: "JWT" };
  const encodePart = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const unsigned = `${encodePart(header)}.${encodePart(payload)}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, textEncoder.encode(unsigned));
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  return `${unsigned}.${signatureB64}`;
}

async function getDriveAccessToken(): Promise<string> {
  const serviceAccount = JSON.parse(GOOGLE_DRIVE_SERVICE_ACCOUNT) as {
    client_email: string;
    private_key: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJwtRs256(serviceAccount.private_key, {
    iss: serviceAccount.client_email,
    scope: DRIVE_SCOPE,
    aud: GOOGLE_OAUTH_URL,
    iat: now,
    exp: now + 3600,
  });

  const res = await fetch(GOOGLE_OAUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`Falha ao autenticar no Google Drive (HTTP ${res.status}).`);

  const data = await res.json();
  return data.access_token as string;
}

async function driveFetch(token: string, path: string, init?: RequestInit): Promise<Response> {
  return await fetch(`${GOOGLE_DRIVE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
}

async function driveJson<T>(res: Response, context: string): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data?.error?.message || `Erro do Google Drive (HTTP ${res.status})`;
    throw new Error(`${context}: ${message}`);
  }
  return data as T;
}

async function findFolder(token: string, name: string, parentId: string): Promise<string | null> {
  const q = `'${parentId}' in parents and name = '${name.replace(/'/g, "\\'")}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const res = await driveFetch(token, `/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10`);
  const data = await driveJson<{ files: { id: string; name: string }[] }>(res, "Listar pastas");
  return data.files?.[0]?.id || null;
}

async function createFolder(token: string, name: string, parentId: string): Promise<string> {
  const res = await driveFetch(token, "/files?fields=id,name", {
    method: "POST",
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  const data = await driveJson<{ id: string }>(res, "Criar pasta");
  return data.id;
}

async function ensureFolder(token: string, name: string, parentId: string): Promise<string> {
  const existing = await findFolder(token, name, parentId);
  if (existing) return existing;
  return await createFolder(token, name, parentId);
}

// Garante 'Biblioteca - {Cliente}' e a subpasta 'backup/' (idempotente)
async function ensureClientLibrary(token: string, clientName: string): Promise<{ libraryId: string; backupId: string }> {
  const libraryId = await ensureFolder(token, `Biblioteca - ${clientName}`, GOOGLE_DRIVE_LIBRARY_FOLDER_ID);
  const backupId = await ensureFolder(token, "backup", libraryId);
  return { libraryId, backupId };
}

// Move todos os .apk da pasta da biblioteca para a pasta de backup
async function moveApksToBackup(token: string, libraryId: string, backupId: string, keepId?: string): Promise<string[]> {
  const q = `'${libraryId}' in parents and name contains '.apk' and trashed = false`;
  const res = await driveFetch(token, `/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=100`);
  const data = await driveJson<{ files: { id: string; name: string }[] }>(res, "Listar APKs");

  const moved: string[] = [];
  for (const file of data.files || []) {
    if (file.id === keepId) continue;
    const moveRes = await driveFetch(
      token,
      `/files/${file.id}?addParents=${backupId}&removeParents=${libraryId}&fields=id,name,parents`,
      { method: "PATCH" },
    );
    const movedFile = await driveJson<{ id: string; name: string }>(moveRes, "Mover APK para backup");
    moved.push(movedFile.name);
  }
  return moved;
}

// Sobe o APK (bytes) na pasta da biblioteca e retorna o id do arquivo
async function uploadApkToLibrary(token: string, fileName: string, bytes: ArrayBuffer, libraryId: string): Promise<{ id: string; name: string }> {
  const uploadRes = await fetch(`${GOOGLE_DRIVE_UPLOAD_API}/files?uploadType=media`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": APK_MIME,
    },
    body: bytes,
  });
  const uploaded = await driveJson<{ id: string; name: string }>(uploadRes, "Upload do APK");

  const patchRes = await driveFetch(
    token,
    `/files/${uploaded.id}?addParents=${libraryId}&fields=id,name,parents`,
    {
      method: "PATCH",
      body: JSON.stringify({ name: fileName }),
    },
  );
  return await driveJson<{ id: string; name: string }>(patchRes, "Mover APK para biblioteca");
}

function getR2ObjectKey(fileUrl: string): string | null {
  if (fileUrl.startsWith(R2_FILE_PREFIX)) return fileUrl.slice(R2_FILE_PREFIX.length);
  if (fileUrl.startsWith("vx-projects/")) return fileUrl;
  try {
    const url = new URL(fileUrl);
    const marker = `/${R2_BUCKET_NAME}/`;
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex === -1) return null;
    return decodeURIComponent(url.pathname.slice(markerIndex + marker.length));
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    if (!GOOGLE_DRIVE_SERVICE_ACCOUNT || !GOOGLE_DRIVE_LIBRARY_FOLDER_ID) {
      return json({ error: "Google Drive não configurado (segredos ausentes)." }, 500);
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization) return json({ error: "Sessão obrigatória." }, 401);

    const sessionClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: identity, error: identityError } = await sessionClient.auth.getUser();
    if (identityError || !identity.user) return json({ error: "Sessão inválida." }, 401);

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: actor } = await admin
      .from("profiles")
      .select("role, vx_role, is_active")
      .eq("id", identity.user.id)
      .maybeSingle();

    const isVxUser = actor?.is_active === true &&
      ["admin","member"].includes(actor.role) && (actor.vx_role === "admin" || actor.vx_role === "programador" || (actor.role === "admin" && actor.vx_role == null));
    if (!isVxUser) return json({ error: "Somente a equipe VX pode sincronizar entregas." }, 403);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body.action !== "string") return json({ error: "Informe a ação." }, 400);

    if (body.action === "sync-original") {
      // Only active internal administrators and programmers can initiate transfers.
      const allowed = actor?.is_active === true && ["admin","member"].includes(actor.role) &&
        (actor.vx_role === "admin" || actor.vx_role === "programador" || (actor.role === "admin" && actor.vx_role == null));
      if (!allowed) return json({error:"Acesso negado."},403);
      const fileId = typeof body.fileId === "string" ? body.fileId : "";
      if (!/^[0-9a-f-]{36}$/i.test(fileId)) return json({error:"Arquivo inválido."},400);
      const {data:job,error:jobError}=await admin.from("vx_drive_jobs").select("*").eq("file_id",fileId).maybeSingle();
      if (jobError || !job) return json({error:"Arquivo fora da fila."},404);
      if (job.status==="synced") return json({success:true,driveFileId:job.drive_file_id});
      if (job.status==="processing" && Date.now()-Date.parse(job.updated_at)<15*60*1000) return json({error:"Transferência em andamento."},409);
      const {data:file}=await admin.from("vx_project_files").select("id,project_id,file_url,file_name,file_size,is_result").eq("id",fileId).maybeSingle();
      if (!file || file.is_result!==false) return json({error:"Arquivo original não encontrado."},404);
      const {data:project}=await admin.from("vx_projects").select("id,client_id").eq("id",file.project_id).maybeSingle();
      const key=getR2ObjectKey(file.file_url);
      if (!project || !key || !key.startsWith("vx-projects/"+project.client_id+"/"+project.id+"/")) return json({error:"Vínculo do arquivo inválido."},400);
      const claimTime=new Date().toISOString();
      const {data:claim,error:claimError}=await admin.from("vx_drive_jobs").update({status:"processing",attempts:job.attempts+1,last_error:null,updated_at:claimTime}).eq("file_id",fileId).eq("updated_at",job.updated_at).select("file_id").maybeSingle();
      if (claimError || !claim) return json({error:"Fila alterada. Atualize e tente novamente."},409);
      try {
        const token=await getDriveAccessToken();
        // Stable ID-based folder names avoid collisions between customers with identical names.
        const root=await ensureFolder(token,"Uploads originais VX",GOOGLE_DRIVE_LIBRARY_FOLDER_ID);
        const companyFolder=await ensureFolder(token,"Cliente "+project.client_id,root);
        const projectFolder=await ensureFolder(token,"Projeto "+project.id,companyFolder);
        const q="'"+projectFolder+"' in parents and trashed = false and appProperties has { key='vxFileId' and value='"+fileId+"' }";
        const existing=await driveJson<{files:{id:string}[]}>(await driveFetch(token,"/files?q="+encodeURIComponent(q)+"&fields=files(id)&pageSize=10"),"Consultar upload existente");
        let driveId=existing.files?.[0]?.id;
        if (!driveId) {
          const source=await fetch(await createR2SignedUrl("GET",key));
          const size=Number(source.headers.get("content-length"));
          if (!source.ok || !source.body || !Number.isSafeInteger(size) || size<=0 || size>100*1024*1024) {
            await source.body?.cancel();
            throw new Error("Arquivo indisponível ou acima do limite de 100 MB desta transferência.");
          }
          const init=await fetch(GOOGLE_DRIVE_UPLOAD_API+"/files?uploadType=resumable&fields=id",{
            method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-Upload-Content-Length":String(size),"X-Upload-Content-Type":"application/octet-stream"},
            body:JSON.stringify({name:String(file.file_name||file.id).slice(0,200),parents:[projectFolder],appProperties:{vxFileId:fileId}})
          });
          const location=init.headers.get("location");
          if(!init.ok||!location||new URL(location).origin!=="https://www.googleapis.com"){await source.body.cancel();throw new Error("Não foi possível iniciar upload no Drive.");}
          const upload=await fetch(location,{method:"PUT",headers:{"Content-Type":"application/octet-stream","Content-Length":String(size)},body:source.body});
          driveId=(await driveJson<{id:string}>(upload,"Transferência do original")).id;
          if(!driveId)throw new Error("Drive não retornou ID.");
        }
        const saved=await admin.from("vx_drive_jobs").update({status:"synced",drive_file_id:driveId,last_error:null,updated_at:new Date().toISOString()}).eq("file_id",fileId).eq("updated_at",claimTime).select("file_id").maybeSingle();
        if(saved.error||!saved.data)throw new Error("Não foi possível confirmar estado da fila.");
        return json({success:true,driveFileId:driveId});
      } catch(e) {
        // Do not expose signed URLs, credentials or provider response bodies to the UI.
        console.error("Falha de sincronização de original",fileId,e instanceof Error?e.name:"unknown");
        await admin.from("vx_drive_jobs").update({status:"failed",last_error:"Transferência não concluída. Verifique configuração, tamanho do arquivo e permissões do Drive.",updated_at:new Date().toISOString()}).eq("file_id",fileId).eq("updated_at",claimTime);
        return json({error:"Falha na transferência do arquivo original."},502);
      }
    }

    if (body.action === "ensure-library") {
      const clientId = typeof body.clientId === "string" ? body.clientId : "";
      if (!clientId) return json({ error: "Informe o clientId." }, 400);

      const { data: client } = await admin.from("clients").select("id, name").eq("id", clientId).maybeSingle();
      if (!client) return json({ error: "Cliente não encontrado." }, 404);

      const token = await getDriveAccessToken();
      const { libraryId, backupId } = await ensureClientLibrary(token, client.name || "Cliente");

      return json({ success: true, libraryFolderId: libraryId, backupFolderId: backupId, clientName: client.name });
    }

    if (body.action === "publish-apk") {
      const clientId = typeof body.clientId === "string" ? body.clientId : "";
      const projectId = typeof body.projectId === "string" ? body.projectId : "";
      const apkUrl = typeof body.apkUrl === "string" ? body.apkUrl : "";
      if (!clientId || !projectId || !apkUrl) {
        return json({ error: "Informe clientId, projectId e apkUrl." }, 400);
      }

      const objectKey = getR2ObjectKey(apkUrl);
      if (!objectKey || !objectKey.endsWith(".apk") || !objectKey.startsWith("vx-projects/"+clientId+"/"+projectId+"/")) return json({ error: "apkUrl inválido (esperado r2://...apk)." }, 400);

      const { data: project } = await admin
        .from("vx_projects")
        .select("id, client_id")
        .eq("id", projectId)
        .eq("client_id", clientId)
        .maybeSingle();
      if (!project) return json({ error: "Projeto não encontrado para este cliente." }, 404);

      const { data: client } = await admin.from("clients").select("id, name").eq("id", clientId).maybeSingle();
      if (!client) return json({ error: "Cliente não encontrado." }, 404);

      // Keep new managed APKs out of the shared distribution folder.
      const {data:registered,error:registeredError}=await admin.from("vx_project_files").select("id").eq("project_id",projectId).eq("file_url",apkUrl).eq("is_result",true).maybeSingle();
      if(registeredError || !registered) return json({error:"Entrega não cadastrada."},404);
      const {data:release,error:releaseError}=await admin.from("vx_apk_releases").select("status").eq("file_id",registered.id).maybeSingle();
      if(releaseError || release?.status!=="legacy") return json({error:"APKs gerenciados são distribuídos somente pelo portal autorizado."},403);
      const fileName = decodeURIComponent(objectKey.split("/").pop() || "entrega.apk");

      const token = await getDriveAccessToken();
      const { libraryId, backupId } = await ensureClientLibrary(token, client.name || "Cliente");


      const bytes = await downloadR2Object(objectKey);
      const uploaded = await uploadApkToLibrary(token, fileName, bytes, libraryId);
      const moved = await moveApksToBackup(token, libraryId, backupId, uploaded.id);

      return json({
        success: true,
        libraryFolderId: libraryId,
        backupFolderId: backupId,
        driveFileId: uploaded.id,
        driveFileName: uploaded.name,
        movedToBackup: moved,
      });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    console.error("drive-manager error:", err);
    return json({ error: err instanceof Error ? err.message : "Falha inesperada na sincronização com o Google Drive." }, 500);
  }
});
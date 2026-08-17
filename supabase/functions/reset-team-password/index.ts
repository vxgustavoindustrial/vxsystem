import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type RequestBody = {
  userId: string;
  newPassword: string;
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Metodo nao permitido." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const authorization = request.headers.get("Authorization") || "";
    if (!authorization) return json({ error: "Sessao obrigatoria." }, 401);

    const sessionClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: identity, error: identityError } = await sessionClient.auth.getUser();
    if (identityError || !identity.user) return json({ error: "Sessao invalida." }, 401);

    const admin = createClient(url, serviceRoleKey);
    const { data: actor } = await admin.from("profiles").select("role, vx_role, is_active").eq("id", identity.user.id).maybeSingle();
    const isAdmin = actor?.is_active === true && (actor.role === "admin" || actor.vx_role === "admin");
    if (!isAdmin) {
      return json({ error: "Somente administradores podem redefinir senhas." }, 403);
    }

    const body = (await request.json()) as RequestBody;
    if (!body.userId || typeof body.userId !== "string") {
      return json({ error: "Informe o id do usuario." }, 400);
    }
    if (!body.newPassword || body.newPassword.length < 10) {
      return json({ error: "Informe uma nova senha segura com ao menos 10 caracteres." }, 400);
    }

    const { data: target } = await admin.from("profiles").select("role, is_active").eq("id", body.userId).maybeSingle();
    if (!target || !["admin", "member"].includes(target.role)) {
      return json({ error: "Usuario nao encontrado ou nao pertence a equipe." }, 404);
    }

    const { error: updateError } = await admin.auth.admin.updateUserById(body.userId, {
      password: body.newPassword,
    });
    if (updateError) return json({ error: updateError.message || "Erro ao redefinir a senha." }, 400);

    return json({ success: true, userId: body.userId });
  } catch {
    return json({ error: "Falha inesperada ao redefinir a senha." }, 500);
  }
});
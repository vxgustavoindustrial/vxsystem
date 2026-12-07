import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/services/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "sonner";
import { KeyRound, Copy, RefreshCw } from "lucide-react";

type License = { id:string; client_id:string; product:string; key_hint:string; status:string; starts_on:string; expires_on:string; device_limit:number };
type Device = { id:string; license_id:string; label:string; activated_at:string; revoked_at:string|null };
type Event = { id:string; license_id:string; action:string; created_at:string };
type Company = {id:string; name:string};
const today = () => new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
const state = (l:License) => l.status !== "active" ? l.status : l.expires_on < today() ? "expired" : l.starts_on > today() ? "scheduled" : "active";
const labels:Record<string,string> = {active:"Ativa",suspended:"Suspensa",revoked:"Revogada",expired:"Vencida",scheduled:"Agendada",created:"Criada",renew:"Renovada",device_activated:"Dispositivo ativado",device_revoked:"Dispositivo desvinculado"};

export function VxLicensesPage({admin=false}:{admin?:boolean}) {
 const {role,profile,clientId,impersonatedClientId,isFinanceiro}=useAuth();
 const canAdmin=(role==="admin"||role==="member")&&(profile?.vx_role==="admin"||(role==="admin"&&!profile?.vx_role));
 const allowed=admin?canAdmin:((role==="client"&&!isFinanceiro)||(canAdmin&&!!impersonatedClientId));
 const [rows,setRows]=useState<License[]>([]),[devices,setDevices]=useState<Device[]>([]),[events,setEvents]=useState<Event[]>([]),[companies,setCompanies]=useState<Company[]>([]);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState("");
 const [company,setCompany]=useState(""),[product,setProduct]=useState("VX Industrial"),[start,setStart]=useState(today),[end,setEnd]=useState(""),[limit,setLimit]=useState("1"),[issued,setIssued]=useState("");
 const [selected,setSelected]=useState(""),[renew,setRenew]=useState("");
 const [activationKey,setActivationKey]=useState(""),[deviceId,setDeviceId]=useState(""),[deviceLabel,setDeviceLabel]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try {
   const q=supabase.from("vx_licenses").select("*").order("created_at",{ascending:false});
   const {data,error:e}=await (admin?q:q.eq("client_id",clientId||""));
   if(e) throw e; const list=(data||[]) as License[];setRows(list);
   if(list.length){const r=await supabase.from("vx_license_devices").select("id,license_id,label,activated_at,revoked_at").in("license_id",list.map(l=>l.id));if(r.error)throw r.error;setDevices(r.data||[]);}
   else setDevices([]);
   if(admin){const c=await supabase.from("clients").select("id,name").is("deleted_at",null).order("name");if(c.error)throw c.error;setCompanies(c.data||[]);}
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível carregar licenças. Verifique a migração.");}
  finally{setLoading(false);}
 },[admin,clientId]);
 useEffect(()=>{if(allowed&&(admin||clientId)){const timer=setTimeout(()=>void load(),0);return()=>clearTimeout(timer);}},[allowed,admin,clientId,load]);
 async function run(fn:()=>Promise<void>){setBusy(true);try{await fn();await load();}catch(e){toast.error(e instanceof Error?e.message:typeof e==="object"&&e&&"message" in e?String(e.message):"Não foi possível concluir.");}finally{setBusy(false);}}
 async function showHistory(id:string){setSelected(id);setRenew("");setEvents([]);if(admin){const r=await supabase.from("vx_license_events").select("id,license_id,action,created_at").eq("license_id",id).order("created_at",{ascending:false});if(r.error)toast.error("Não foi possível carregar histórico.");else setEvents(r.data||[]);}}
 if(!allowed)return <Navigate to="/unauthorized" replace/>; if(!admin&&!clientId)return <p>Conta não vinculada a uma empresa.</p>;
 const filtered=rows.filter(l=>[l.product,l.key_hint,companies.find(c=>c.id===l.client_id)?.name||""].join(" ").toLowerCase().includes(search.toLowerCase()));
 return <div className="space-y-6">
  <PageHeader title={admin?"Gestão de licenças":"Minhas licenças"} description="Validade, situação e dispositivos vinculados." actions={<Button variant="outline" onClick={()=>void load()} disabled={loading}><RefreshCw/>Atualizar</Button>}/>
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Total",rows.length],["Ativas",rows.filter(l=>state(l)==="active").length],["Vencidas",rows.filter(l=>state(l)==="expired").length],["Suspensas / revogadas",rows.filter(l=>["suspended","revoked"].includes(l.status)).length]].map(([label,value])=><div key={label} className="vx-kpi"><p className="vx-kpi-label">{label}</p><p className="text-3xl font-bold tabular-nums">{value}</p></div>)}</div>
  {admin&&<form className="rounded-lg border bg-card p-5 space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await supabase.rpc("vx_create_license",{p_client:company,p_product:product,p_start:start,p_end:end,p_limit:Number(limit)});if(r.error)throw r.error;setIssued(String(r.data));toast.success("Licença criada.");});}}>
   <h2 className="font-semibold flex gap-2"><KeyRound className="h-4 w-4"/>Nova licença</h2>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <label className="space-y-1 text-sm">Empresa<select required className="h-10 w-full rounded-md border bg-secondary px-3" value={company} onChange={e=>setCompany(e.target.value)}><option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="space-y-1 text-sm">Software<Input required maxLength={120} value={product} onChange={e=>setProduct(e.target.value)}/></label>
    <label className="space-y-1 text-sm">Início<Input required type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
    <label className="space-y-1 text-sm">Vencimento<Input required type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label>
    <label className="space-y-1 text-sm">Limite de dispositivos<Input required type="number" min={1} max={1000} value={limit} onChange={e=>setLimit(e.target.value)}/></label>
   </div><Button type="submit" disabled={busy||!company||!end||!!issued}>Gerar licença</Button>
   {issued&&<div className="rounded-md border border-primary bg-secondary p-3 space-y-2"><p className="text-sm font-semibold">Chave exibida apenas uma vez. Entregue-a ao cliente por canal seguro.</p><code className="break-all text-xs">{issued}</code><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={()=>void navigator.clipboard.writeText(issued).then(()=>toast.success("Chave copiada"),()=>toast.error("Não foi possível copiar"))}><Copy/>Copiar</Button><Button type="button" variant="outline" onClick={()=>{if(confirm("Você guardou a chave? Ela não poderá ser recuperada."))setIssued("");}}>Ocultar chave</Button></div></div>}
  </form>}
  {!admin&&role==="client"&&<form className="rounded-lg border bg-card p-5 space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await supabase.rpc("vx_activate_license",{p_key:activationKey.trim(),p_device:deviceId.trim(),p_label:deviceLabel.trim()});if(r.error)throw r.error;setActivationKey("");setDeviceId("");setDeviceLabel("");toast.success("Dispositivo registrado. A validação no APK depende da integração do software.");});}}>
  <h2 className="font-semibold">Registrar dispositivo</h2><p className="text-xs text-muted-foreground">Use a chave recebida da VX e o identificador fornecido pelo software. Não invente identificadores.</p>
  <div className="grid gap-3 sm:grid-cols-3"><label>Chave<Input required type="password" autoComplete="off" value={activationKey} onChange={e=>setActivationKey(e.target.value)}/></label><label>Identificador<Input required minLength={16} maxLength={256} value={deviceId} onChange={e=>setDeviceId(e.target.value)}/></label><label>Nome do dispositivo<Input required maxLength={120} value={deviceLabel} onChange={e=>setDeviceLabel(e.target.value)}/></label></div><Button disabled={busy}>Registrar</Button>
  </form>}
  <Input placeholder="Buscar software, empresa ou final da chave" value={search} onChange={e=>setSearch(e.target.value)}/>
  {loading?<p className="text-muted-foreground">Carregando…</p>:error?<p role="alert" className="text-destructive">{error}</p>:filtered.length===0?<p className="rounded-lg border bg-card p-6 text-muted-foreground">Nenhuma licença encontrada.</p>:<div className="space-y-3">{filtered.map(l=>{
   const list=devices.filter(d=>d.license_id===l.id);const active=list.filter(d=>!d.revoked_at);
   return <section key={l.id} className="rounded-lg border bg-card p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">{l.product}</h3><p className="text-xs text-muted-foreground">{admin&&companies.find(c=>c.id===l.client_id)?.name} · final {l.key_hint}</p></div><span className="rounded border bg-secondary px-2 py-1 text-xs">{labels[state(l)]||state(l)}</span></div>
   <p className="text-sm text-muted-foreground">De {l.starts_on} até {l.expires_on} · {active.length}/{l.device_limit} dispositivos</p>
   <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>void showHistory(l.id)}>Detalhes</Button>{admin&&l.status!=="revoked"&&<>{[l.status==="active"?"suspended":"active","revoked"].map(action=><Button key={action} variant={action==="revoked"?"destructive":"outline"} size="sm" disabled={busy} onClick={()=>{if(confirm("Confirmar alteração de licença?"))void run(async()=>{const r=await supabase.rpc("vx_change_license",{p_id:l.id,p_action:action});if(r.error)throw r.error;toast.success("Licença atualizada.");});}}>{action==="suspended"?"Suspender":action==="active"?"Reativar":"Revogar"}</Button>)}</>}</div>
   {selected===l.id&&<div className="border-t pt-3 space-y-3">{admin&&l.status!=="revoked"&&<div className="flex flex-wrap gap-2"><Input className="w-auto" aria-label="Novo vencimento" type="date" value={renew} onChange={e=>setRenew(e.target.value)}/><Button size="sm" disabled={busy||renew<=l.expires_on} onClick={()=>void run(async()=>{const r=await supabase.rpc("vx_change_license",{p_id:l.id,p_action:"renew",p_end:renew});if(r.error)throw r.error;await showHistory(l.id);toast.success("Licença renovada.");})}>Renovar</Button></div>}
   <p className="text-sm font-semibold">Dispositivos</p>{list.length===0&&<p className="text-xs text-muted-foreground">Nenhum dispositivo.</p>}{list.map(d=><div key={d.id} className="flex justify-between gap-2 rounded border p-2 text-sm"><span>{d.label} · {d.revoked_at?"Desvinculado":"Ativo"}</span>{admin&&!d.revoked_at&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>{if(confirm("Desvincular dispositivo?"))void run(async()=>{const r=await supabase.rpc("vx_revoke_device",{p_id:d.id});if(r.error)throw r.error;await showHistory(l.id);});}}>Desvincular</Button>}</div>)}
   {admin&&<><p className="text-sm font-semibold">Histórico</p>{events.map(e=><p key={e.id} className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString("pt-BR")} · {labels[e.action]||e.action}</p>)}</>}</div>}
   </section>;
  })}</div>}
 </div>;
}

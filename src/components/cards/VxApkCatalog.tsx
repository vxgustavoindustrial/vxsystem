import { useCallback,useEffect,useState } from "react";
import { supabase } from "@/services/supabase";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { KeyRound, Package, ShieldCheck } from "lucide-react";

type FileRef={id:string;file_name:string;file_url:string;file_type:string;file_size:number|null;is_result:boolean;created_at:string;drive_file_id?:string|null};
type Release={file_id:string;product:string|null;version:string|null;status:string;updated_at:string};
type License={product:string;status:string;starts_on:string;expires_on:string};
type Event={id:string;file_id:string;created_at:string};
const labels:Record<string,string>={legacy:"Legado",draft:"Rascunho",published:"Publicado",restricted:"Restrito"};
const apk=(f:FileRef)=>f.is_result&&(["apk","application/vnd.android.package-archive"].includes(f.file_type?.toLowerCase())||f.file_name?.toLowerCase().endsWith(".apk")||f.file_url?.toLowerCase().endsWith(".apk"));

export function VxApkCatalog({clientId,projectId,files}:{clientId:string;projectId:string;files:FileRef[]}){
 const {role,profile}=useAuth();
 const canAdmin=(role==="admin"||role==="member")&&(profile?.vx_role==="admin"||(role==="admin"&&!profile?.vx_role));
 const [releases,setReleases]=useState<Release[]>([]),[licenses,setLicenses]=useState<License[]>([]),[events,setEvents]=useState<Event[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [editing,setEditing]=useState(""),[product,setProduct]=useState(""),[version,setVersion]=useState(""),[status,setStatus]=useState("draft"),[busy,setBusy]=useState(false),[ack,setAck]=useState(false),[history,setHistory]=useState("");
 const list=files.filter(apk);
 const ids=list.map(f=>f.id).join(",");
 const load=useCallback(async()=>{
  setLoading(true);setError("");setReleases([]);setEvents([]);
  try{
   if(!ids){setLicenses([]);return;}
   const r=await supabase.from("vx_apk_releases").select("file_id,product,version,status,updated_at").in("file_id",ids.split(","));
   if(r.error)throw r.error;setReleases(r.data||[]);
   if(canAdmin){
    const l=await supabase.from("vx_licenses").select("product,status,starts_on,expires_on").eq("client_id",clientId);
    if(l.error)throw l.error;setLicenses(l.data||[]);
    const e=await supabase.from("vx_apk_download_events").select("id,file_id,created_at").in("file_id",ids.split(",")).order("created_at",{ascending:false}).limit(100);
    if(e.error)throw e.error;setEvents(e.data||[]);
   }
  }catch{setError("Não foi possível carregar o catálogo. Verifique a migração e permissões.");}finally{setLoading(false);}
 },[ids,clientId,canAdmin]);
 useEffect(()=>{const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);},[load]);
 const products=[...new Set(licenses.map(l=>l.product))].sort();
 const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
 async function save(id:string){setBusy(true);try{const r=await supabase.rpc("vx_configure_apk",{p_file:id,p_product:product||null,p_version:version.trim()||null,p_status:status});if(r.error)throw r.error;toast.success("Distribuição atualizada.");setEditing("");await load();}catch(e){toast.error(typeof e==="object"&&e&&"message" in e?String(e.message):"Não foi possível atualizar.");}finally{setBusy(false);}}
 return <section className="space-y-3 rounded-lg border bg-card p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="flex items-center gap-2 font-semibold"><Package className="h-4 w-4"/>Gerenciamento de APKs</h3><p className="text-xs text-muted-foreground">Versões, licenças e distribuição deste projeto.</p></div><Button variant="outline" size="sm" onClick={()=>void load()} disabled={loading||busy}>Atualizar</Button></div>
  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(labels).map(([k,v])=><div key={k} className="rounded-md border bg-secondary p-3"><p className="text-xs text-muted-foreground">{v}</p><p className="text-xl font-bold tabular-nums">{releases.filter(r=>r.status===k).length}</p></div>)}</div>
  <p className="text-xs text-muted-foreground">Novos APKs ficam em rascunho. A publicação exige produto vinculado a licenças da empresa. Não sincronizamos APKs gerenciados para a pasta compartilhada do Drive. Cópias anteriores e aplicativos instalados não são revogados por este controle.</p>
  {loading?<p>Carregando catálogo…</p>:error?<p role="alert" className="text-destructive text-sm">{error}</p>:list.length===0?<p className="text-sm text-muted-foreground">Nenhum APK neste projeto. Envie uma nova entrega abaixo.</p>:list.map(f=>{
   const r=releases.find(x=>x.file_id===f.id);
   const supported=f.file_url.startsWith("r2://vx-projects/"+clientId+"/"+projectId+"/")&&f.file_url.toLowerCase().endsWith(".apk");
   const active=licenses.filter(l=>l.product===r?.product&&l.status==="active"&&l.starts_on<=today&&l.expires_on>=today).length;
   return <div key={f.id} className="space-y-3 rounded-md border p-3">
    <div className="flex flex-wrap justify-between gap-2"><div className="min-w-0"><p className="break-all font-medium">{f.file_name}</p><p className="text-xs text-muted-foreground">{r?.version?"Versão "+r.version:"Versão não cadastrada"} · {r?.product||"Sem produto"} · {f.file_size? (f.file_size/1048576).toFixed(1)+" MB":"Tamanho não informado"}</p></div><span className="h-fit rounded border bg-secondary px-2 py-1 text-xs">{r?labels[r.status]:"Sem registro"}</span></div>
    {canAdmin&&r?.product&&<p className="flex items-center gap-1 text-xs text-muted-foreground"><KeyRound className="h-3 w-3"/>{active} licença(s) ativa(s) para o produto nesta empresa</p>}
    {(!supported||r?.status==="legacy"||f.drive_file_id)&&<p className="text-xs text-amber-600 dark:text-amber-400">{!supported?"Arquivo legado fora do R2 canônico: reenvie como nova entrega para gerenciar.": "Entrega anterior pode ter cópias no Drive; revise o compartilhamento antes de restringir."}</p>}
    <div className="flex flex-wrap gap-2">{canAdmin&&r&&supported&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>{setEditing(f.id);setProduct(r.product||"");setVersion(r.version||"");setStatus(r.status==="legacy"?"draft":r.status);setAck(false);}}>Configurar distribuição</Button>}{canAdmin&&<Button variant="ghost" size="sm" onClick={()=>setHistory(history===f.id?"":f.id)}>Histórico</Button>}</div>
    {editing===f.id&&canAdmin&&<form className="space-y-3 border-t pt-3" onSubmit={e=>{e.preventDefault();if(status==="published"&&(!product||!version.trim()))return;if(!ack)return;void save(f.id);}}>
     <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">Produto<select className="h-10 w-full rounded-md border bg-secondary px-2" value={product} onChange={e=>setProduct(e.target.value)}><option value="">Selecione a licença</option>{products.map(x=><option key={x} value={x}>{x}</option>)}</select></label><label className="text-sm">Versão<Input value={version} maxLength={80} onChange={e=>setVersion(e.target.value)} placeholder="Ex.: 1.0.0"/></label><label className="text-sm">Status<select className="h-10 w-full rounded-md border bg-secondary px-2" value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(labels).filter(([k])=>k!=="legacy").map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
     {products.length===0&&<p className="text-xs text-muted-foreground">Cadastre uma licença para esta empresa antes de publicar.</p>}
     <label className="flex gap-2 text-xs"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>Entendo que links e cópias externas anteriores não são revogados automaticamente.</label>
     <div className="flex gap-2"><Button disabled={busy||!ack||(status==="published"&&(!product||!version.trim()))}><ShieldCheck/>Salvar</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setEditing("")}>Cancelar</Button></div>
    </form>}
    {history===f.id&&canAdmin&&<div className="border-t pt-3 text-xs text-muted-foreground"><p className="font-medium text-foreground">Links de download emitidos (até 100 mais recentes do projeto)</p>{events.filter(e=>e.file_id===f.id).length===0?<p>Nenhum registro nesta amostra.</p>:events.filter(e=>e.file_id===f.id).map(e=><p key={e.id}>{new Date(e.created_at).toLocaleString("pt-BR")}</p>)}<p>Emissão de link não comprova download concluído ou instalação.</p></div>}
   </div>;
  })}
 </section>;
}

import { useCallback,useEffect,useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "@/services/supabase";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/ui/PageHeader";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
type Contract={id:string;client_id:string;title:string;kind:string;status:string;starts_on:string|null;expires_on:string|null;file_path:string};
const types:Record<string,string>={service:"Prestação de serviços",license:"Licença",nda:"Confidencialidade",amendment:"Aditivo"};
const states:Record<string,string>={draft:"Rascunho",active:"Vigente",closed:"Encerrado"};
export function VxContractsPage({admin=false}:{admin?:boolean}){
 const {role,profile,clientId,impersonatedClientId,isProjetista}=useAuth();
 const canAdmin=(role==="admin"||role==="member")&&(profile?.vx_role==="admin"||(role==="admin"&&!profile?.vx_role));
 const finance=(role==="admin"||role==="member")&&profile?.vx_role==="financeiro";
 const allowed=admin?(canAdmin||finance):((role==="client"&&!isProjetista)||(canAdmin&&!!impersonatedClientId));
 const [rows,setRows]=useState<Contract[]>([]),[companies,setCompanies]=useState<{id:string;name:string}[]>([]);
 const [company,setCompany]=useState(""),[title,setTitle]=useState(""),[kind,setKind]=useState("service"),[start,setStart]=useState(""),[end,setEnd]=useState(""),[status,setStatus]=useState("draft"),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const load=useCallback(async()=>{setLoading(true);setError("");try{const q=supabase.from("vx_contracts").select("*").order("created_at",{ascending:false});const r=await(admin?q:q.eq("client_id",clientId||"").in("status",["active","closed"]));if(r.error)throw r.error;setRows(r.data||[]);if(admin){const c=await supabase.from("clients").select("id,name").is("deleted_at",null).order("name");if(c.error)throw c.error;setCompanies(c.data||[]);}}catch{setError("Não foi possível carregar contratos. Verifique a migração.");}finally{setLoading(false);}},[admin,clientId]);
 useEffect(()=>{if(allowed&&(admin||clientId)){const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);}},[allowed,admin,clientId,load]);
 if(!allowed)return <Navigate to="/unauthorized" replace/>; if(!admin&&!clientId)return <p>Conta não vinculada a uma empresa.</p>;
 return <div className="space-y-6"><PageHeader title={admin?"Contratos":"Meus contratos"} description="Documentos contratuais e vigências."/>
 {admin&&<form className="space-y-3 rounded-lg border bg-card p-5" onSubmit={async e=>{e.preventDefault();if(!file||file.type!=="application/pdf"||file.size>52428800)return toast.error("Selecione um PDF de até 50 MB.");setBusy(true);const path=company+"/"+crypto.randomUUID()+".pdf";try{const u=await supabase.storage.from("vx-contracts").upload(path,file,{contentType:"application/pdf",upsert:false});if(u.error)throw u.error;const r=await supabase.from("vx_contracts").insert({client_id:company,title:title.trim(),kind,starts_on:start||null,expires_on:end||null,status,file_path:path});if(r.error){await supabase.storage.from("vx-contracts").remove([path]);throw r.error;}toast.success("Contrato anexado.");setTitle("");setFile(null);await load();}catch{toast.error("Não foi possível anexar contrato.");}finally{setBusy(false);}}}>
 <h2 className="font-semibold">Anexar contrato</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 <label>Empresa<select required className="h-10 w-full rounded-md border bg-secondary px-3" value={company} onChange={e=>setCompany(e.target.value)}><option value="">Selecione</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label>Título<Input required maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <label>Tipo<select className="h-10 w-full rounded-md border bg-secondary px-3" value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(types).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Início<Input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Vencimento<Input type="date" min={start||undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label>
 <label>Status<select className="h-10 w-full rounded-md border bg-secondary px-3" value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label className="sm:col-span-2">Arquivo PDF<Input required type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)}/></label></div><Button disabled={busy||!file||!company}>Anexar PDF</Button></form>}
 {loading?<p>Carregando…</p>:error?<p role="alert" className="text-destructive">{error}</p>:rows.length===0?<p className="rounded-lg border bg-card p-6 text-muted-foreground">Nenhum contrato encontrado.</p>:rows.map(c=><section key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4"><div><h3 className="font-semibold">{c.title}</h3><p className="text-xs text-muted-foreground">{admin&&companies.find(x=>x.id===c.client_id)?.name} · {types[c.kind]} · {c.expires_on&&c.expires_on<new Date().toLocaleDateString("sv-SE")&&c.status==="active"?"Vencido":states[c.status]}</p><p className="text-xs text-muted-foreground">{c.starts_on||"—"} a {c.expires_on||"—"}</p></div><div className="flex flex-wrap gap-2">{(!admin||canAdmin)&&<Button variant="outline" size="sm" onClick={async()=>{const r=await supabase.storage.from("vx-contracts").createSignedUrl(c.file_path,120);if(r.error)toast.error("Não foi possível abrir PDF.");else window.open(r.data.signedUrl,"_blank","noopener,noreferrer");}}>Abrir PDF</Button>}{admin&&<select aria-label="Alterar status" className="rounded border bg-secondary px-2 text-sm" disabled={busy} value={c.status} onChange={async e=>{const value=e.target.value;if(!confirm("Alterar visibilidade e status do contrato?"))return;setBusy(true);const r=await supabase.from("vx_contracts").update({status:value}).eq("id",c.id);if(r.error)toast.error("Falha ao atualizar.");else await load();setBusy(false);}}>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>}</div></section>)}
 </div>;
}

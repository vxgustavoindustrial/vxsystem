import { useCallback,useEffect,useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/services/supabase";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
type Job={file_id:string;status:string;attempts:number;last_error:string|null;drive_file_id:string|null;updated_at:string;vx_project_files:{file_name:string;file_size:number;project_id:string}|null};
const labels:Record<string,string>={pending:"Pendente",processing:"Processando",synced:"Sincronizado",failed:"Falhou"};
export function VxDriveJobsPage(){
 const {role,profile}=useAuth();
 const allowed=(role==="admin"||role==="member")&&(profile?.vx_role==="admin"||profile?.vx_role==="programador"||(role==="admin"&&!profile?.vx_role));
 const [rows,setRows]=useState<Job[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState("");
 const load=useCallback(async()=>{setLoading(true);const r=await supabase.from("vx_drive_jobs").select("file_id,status,attempts,last_error,drive_file_id,updated_at,vx_project_files(file_name,file_size,project_id)").order("updated_at",{ascending:false}).limit(200);if(r.error)setError("Não foi possível carregar fila. Verifique a migração.");else{setError("");setRows((r.data||[]) as unknown as Job[]);}setLoading(false);},[]);
 useEffect(()=>{if(allowed){const t=setTimeout(()=>void load(),0);return()=>clearTimeout(t);}},[allowed,load]);
 if(!allowed)return <Navigate to="/unauthorized" replace/>;
 async function sync(id:string){setBusy(id);try{const r=await supabase.functions.invoke("drive-manager",{body:{action:"sync-original",fileId:id}});if(r.error||!r.data?.success)throw r.error||new Error("Falha de sincronização.");toast.success("Arquivo sincronizado.");}catch{toast.error("Falha ao sincronizar. Consulte o estado da fila.");}finally{setBusy("");await load();}}
 return <div className="space-y-6"><PageHeader title="Uploads no Drive" description="Fila de arquivos originais recebidos no R2. Os arquivos permanecem no R2." actions={<Button variant="outline" onClick={()=>void load()} disabled={loading||!!busy}>Atualizar</Button>}/><p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Os uploads entram automaticamente na fila. Nesta versão, a transferência é iniciada pela equipe, um arquivo por vez. Arquivos acima de 100 MB exigem um worker de transferência dedicado.</p>
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(labels).map(([k,v])=><div className="vx-kpi" key={k}><p className="vx-kpi-label">{v}</p><p className="text-3xl font-bold">{rows.filter(j=>j.status===k).length}</p><p className="text-xs text-muted-foreground">Entre os últimos 200</p></div>)}</div>
 {loading?<p>Carregando…</p>:error?<p role="alert" className="text-destructive">{error}</p>:rows.length===0?<p className="rounded border p-5">Nenhum upload na fila.</p>:rows.map(j=><div key={j.file_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4"><div className="min-w-0"><p className="break-all font-semibold">{j.vx_project_files?.file_name||j.file_id}</p><p className="text-xs text-muted-foreground">{labels[j.status]} · {j.attempts} tentativa(s) · {new Date(j.updated_at).toLocaleString("pt-BR")}</p>{j.last_error&&<p className="text-xs text-destructive">{j.last_error}</p>}</div>{j.status!=="synced"&&<Button size="sm" variant="outline" disabled={!!busy} onClick={()=>void sync(j.file_id)}>{busy===j.file_id?"Sincronizando…":j.status==="pending"?"Sincronizar":"Tentar novamente"}</Button>}</div>)}
 </div>;
}

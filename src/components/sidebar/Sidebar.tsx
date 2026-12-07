import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useSidebarStore } from "../../store/sidebarStore";
import { useAuth } from "../../hooks/useAuth";
import { SidebarGroup } from "./SidebarGroup";
import { SidebarItem } from "./SidebarItem";
import { LayoutDashboard, CreditCard, Upload, Cpu, Library, Glasses, Headphones, LogOut, Users, Milestone, FolderOpen, KeyRound, FileSignature, HardDrive } from "lucide-react";
import { supabase } from "../../services/supabase";
import { useAuthStore } from "../../store/authStore";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../ui/sheet";
import { ThemeToggle } from "../ui/ThemeToggle";

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { role, isVxAdmin, isVxProgramador, isVxFinanceiro, isProjetista, isFinanceiro } = useAuth();
  const { profile } = useAuthStore();
  const navigate = useNavigate();
  const agency = role === "admin" || role === "member";
  const opsAdmin = agency && (profile?.vx_role === "admin" || (role === "admin" && !profile?.vx_role));
  const roleLabel = agency ? (isVxProgramador ? "Programador" : isVxFinanceiro ? "Financeiro VX" : "Administrador") : "Cliente";

  const handleLogout = async () => {
    try { await supabase.auth.signOut(); }
    catch (e) { console.error("Erro ao fazer logout:", e); }
    finally { useAuthStore.getState().clear(); navigate("/login", { replace: true }); }
  };

  return <>
    <header className="shrink-0 border-b px-3.5 pb-4 pt-5">
      <div className="text-sm font-bold leading-tight tracking-tight">VX Industrial</div>
      <div className="mb-3 mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">{roleLabel}</div>
      <ThemeToggle />
    </header>
    <nav aria-label="Navegação principal" className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-3">
      {agency ? <>
        <SidebarGroup label="Principal">
          <SidebarItem icon={LayoutDashboard} label="Dashboard" href="/admin" onNavigate={onNavigate} />
          {opsAdmin && <SidebarItem icon={KeyRound} label="Licenças" href="/admin/licenses" onNavigate={onNavigate} />}
          {(opsAdmin || isVxFinanceiro) && <SidebarItem icon={FileSignature} label="Contratos" href="/admin/contracts" onNavigate={onNavigate} />}
          {(opsAdmin || isVxProgramador) && <SidebarItem icon={HardDrive} label="Uploads no Drive" href="/admin/drive" onNavigate={onNavigate} />}
          {isVxAdmin && <SidebarItem icon={Users} label="Clientes" href="/admin/clients" onNavigate={onNavigate} />}
          {isVxAdmin && <SidebarItem icon={Users} label="Equipe" href="/admin/team" onNavigate={onNavigate} />}
        </SidebarGroup>
        {isVxFinanceiro && <SidebarGroup label="Financeiro">
          <SidebarItem icon={CreditCard} label="Financeiro" href="/admin/financeiro" onNavigate={onNavigate} />
        </SidebarGroup>}
        {isVxProgramador && <SidebarGroup label="Operação do cliente">
          <SidebarItem icon={Upload} label="Uploads Recebidos" href="/admin/uploads" onNavigate={onNavigate} />
          <SidebarItem icon={Cpu} label="Processamento" href="/admin/processing" onNavigate={onNavigate} />
          <SidebarItem icon={Library} label="Biblioteca" href="/admin/library" onNavigate={onNavigate} />
          <SidebarItem icon={Glasses} label="Instalação" href="/admin/installation" onNavigate={onNavigate} />
        </SidebarGroup>}
        {isVxAdmin && <SidebarGroup label="Atendimento"><SidebarItem icon={Headphones} label="SAC" href="/admin/support" onNavigate={onNavigate} /></SidebarGroup>}
      </> : <>
        <SidebarGroup label="Principal">
          <SidebarItem icon={LayoutDashboard} label="Dashboard" href="/client" onNavigate={onNavigate} />
          {!isFinanceiro && <SidebarItem icon={KeyRound} label="Minhas Licenças" href="/client/licenses" onNavigate={onNavigate} />}
          {!isProjetista && <SidebarItem icon={FileSignature} label="Meus Contratos" href="/client/contracts" onNavigate={onNavigate} />}
          <SidebarItem icon={Milestone} label="Jornada VX" href="/client/onboarding" onNavigate={onNavigate} />
        </SidebarGroup>
        <SidebarGroup label="Suporte">
          <SidebarItem icon={Headphones} label="SAC" href="/client/support" onNavigate={onNavigate} />
          {!isProjetista && <SidebarItem icon={CreditCard} label="Financeiro" href="/client/financial" onNavigate={onNavigate} />}
          {!isProjetista && <SidebarItem icon={FolderOpen} label="Documentos" href="/client/documents" onNavigate={onNavigate} />}
        </SidebarGroup>
      </>}
    </nav>
    <footer className="shrink-0 space-y-2 border-t p-3">
      <div className="flex min-w-0 items-center gap-2 rounded-md border bg-secondary p-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-foreground text-xs font-bold text-background">{profile?.full_name?.charAt(0) || "U"}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold" title={profile?.full_name}>{profile?.full_name || "Conta VX"}</p>
          <p className="truncate text-[10px] text-muted-foreground" title={profile?.email}>{profile?.email || roleLabel}</p>
        </div>
      </div>
      <button onClick={handleLogout} className="flex min-h-9 w-full items-center justify-center gap-2 rounded-md border bg-secondary text-xs text-muted-foreground transition-colors hover:text-foreground" type="button"><LogOut className="h-3.5 w-3.5"/> Sair</button>
    </footer>
  </>;
}

export function Sidebar() {
  const { isExpanded, isMobile, expand, collapse, setIsMobile } = useSidebarStore();
  useEffect(() => {
    const checkMobile = () => { const mobile = window.innerWidth < 768; setIsMobile(mobile); if (mobile) collapse(); };
    checkMobile(); window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, [setIsMobile, collapse]);
  if (isMobile) return (
    <Sheet open={isExpanded} onOpenChange={open => open ? expand() : collapse()}>
      <SheetContent side="left" className="flex w-64 flex-col border-r bg-card p-0">
        <SheetHeader className="sr-only"><SheetTitle>Menu de navegação</SheetTitle></SheetHeader>
        <SidebarContent onNavigate={collapse}/>
      </SheetContent>
    </Sheet>
  );
  return <aside className="hidden h-full w-[var(--vx-sidebar-width)] shrink-0 flex-col border-r bg-card md:flex"><SidebarContent/></aside>;
}

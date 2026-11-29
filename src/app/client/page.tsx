import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Bell, MessageSquare, Rocket } from "lucide-react";

import { supabase } from "@/services/supabase";
import { useAuth } from "@/hooks/useAuth";
import { DashboardHero, DashboardAction } from "@/components/ui/DashboardHero";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";


import { ClientProjectRoadmap } from "@/components/cards/ClientProjectRoadmap";
import { toast } from "sonner";

interface DashboardData {
  active_projects: number;
  completed_projects: number;
  open_tasks: number;
  open_tickets: number;
  unread_notifications: number;
  pending_invoices: number;
  pending_value: number;
}

function StatCard({
  title,
  value,
  icon: Icon,
  href,
  description,
}: {
  title: string;
  value: string | number;
  icon: React.ElementType;
  href?: string;
  description?: string;
}) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="vx-kpi-label">{title}</p>
        <span className="vx-kpi-icon"><Icon className="h-3.5 w-3.5" /></span>
      </div>
      <div>
        <p className="text-[26px] font-bold leading-tight tracking-tight tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      {href && <ArrowRight className="absolute bottom-4 right-4 h-3.5 w-3.5 text-muted-foreground"/>}
    </>
  );
  return href ? <Link to={href} className="vx-kpi transition-colors hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{content}</Link> : <div className="vx-kpi">{content}</div>;
}
export function ClientDashboard() {
  const { clientId, isProjetista, profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchDashboard() {
      if (!clientId) return;

      try {
        setLoading(true);

        const promises = [
          supabase.from("vx_projects").select("id, status", { count: "exact", head: true }).eq("client_id", clientId),
          supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("client_id", clientId).in("status", ["open", "in_progress"]),
          supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
        ] as const;

        const [projectsRes, ticketsRes, notifsRes] = await Promise.all(promises);

        setData({
          active_projects: projectsRes.count || 0,
          completed_projects: 0,
          open_tasks: 0,
          open_tickets: ticketsRes.count || 0,
          unread_notifications: notifsRes.count || 0,
          pending_invoices: 0,
          pending_value: 0,
        });
      } catch (err) {
        console.error("Erro ao carregar dashboard:", err);
        toast.error("Nao foi possivel carregar alguns dados do dashboard.");
      } finally {
        setLoading(false);
      }
    }

    void fetchDashboard();
  }, [clientId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <DashboardHero label="Cliente" title={profile?.full_name || "Dashboard"} description="Visão geral do seu projeto na VX." />
        <LoadingSkeleton type="card" rows={1} cols={4} />
        <LoadingSkeleton type="card" rows={1} cols={3} />
      </div>
    );
  }

  const stats = data || {
    active_projects: 0,
    completed_projects: 0,
    open_tasks: 0,
    open_tickets: 0,
    unread_notifications: 0,
    pending_invoices: 0,
    pending_value: 0,
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <DashboardHero label="Cliente" title={profile?.full_name || "Dashboard"} description="Gerencie seus projetos, etapas e próximos passos." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Projetos em Andamento"
          value={stats.active_projects}
          icon={Rocket}
          href="/client/onboarding"
          description="Fluxo industrial ativo"
        />
        <StatCard
          title="Chamados Abertos"
          value={stats.open_tickets}
          icon={MessageSquare}
          href="/client/support"
          description="Suporte em andamento"
        />
        <StatCard
          title="Notificações não lidas"
          value={stats.unread_notifications}
          icon={Bell}
          href="/client/support"
          description="Atualizações do sistema"
        />
      </div>

      <ClientProjectRoadmap clientId={clientId || ""} />

      {!isProjetista && (
        <section className="grid gap-3 sm:grid-cols-2" aria-label="Ações rápidas">
          <DashboardAction title="Jornada VX" description="Acompanhe as etapas do seu projeto." icon={Rocket} href="/client/onboarding" />
          <DashboardAction title="SAC" description="Abra e acompanhe chamados." icon={MessageSquare} href="/client/support" />
        </section>
      )}
    </div>
  );
}

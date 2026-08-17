import { ClientSummaryGrid } from '@/components/cards/ClientSummaryGrid';
import { TeamActivityFeed } from '@/components/cards/TeamActivityFeed';
import { ProgramadorDashboard } from '@/components/cards/ProgramadorDashboard';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/hooks/useAuth';

export function AdminDashboard() {
  const { isVxProgramador, isVxAdmin, isVxFinanceiro } = useAuth();

  // Dashboard exclusivo do programador: apenas Notificacoes + Projetos Finalizados
  // (RPC get_programador_dashboard). Sem modulo Clientes para este perfil.
  const isProgramadorOnly = isVxProgramador && !isVxAdmin && !isVxFinanceiro;

  if (isProgramadorOnly) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Dashboard do Programador"
          description="Notificações e projetos finalizados."
        />
        <ProgramadorDashboard />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard da Agência"
        description="Visão geral e desempenho de todos os clientes."
      />

      <ClientSummaryGrid />

      <div className="grid grid-cols-1 gap-6">
        <TeamActivityFeed />
      </div>
    </div>
  );
}
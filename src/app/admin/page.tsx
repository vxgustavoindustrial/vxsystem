import { ClientSummaryGrid } from '@/components/cards/ClientSummaryGrid';
import { TeamActivityFeed } from '@/components/cards/TeamActivityFeed';
import { ProgramadorDashboard } from '@/components/cards/ProgramadorDashboard';
import { DashboardHero, DashboardAction } from '@/components/ui/DashboardHero';
import { useAuth } from '@/hooks/useAuth';
import { Users, Headphones, CreditCard, Upload, Cpu, Library, Glasses } from 'lucide-react';

export function AdminDashboard() {
  const { isVxProgramador, isVxAdmin, isVxFinanceiro } = useAuth();
  const isProgramadorOnly = isVxProgramador && !isVxAdmin && !isVxFinanceiro;
  if (isProgramadorOnly) return (
    <div className="space-y-6">
      <DashboardHero label="Programador" title="Dashboard do Programador" description="Notificações e projetos finalizados." />
      <ProgramadorDashboard />
      <section className="grid gap-3 sm:grid-cols-2">
        <DashboardAction title="Uploads recebidos" description="Consulte os projetos enviados." icon={Upload} href="/admin/uploads"/>
        <DashboardAction title="Processamento" description="Acompanhe os projetos em produção." icon={Cpu} href="/admin/processing"/>
        <DashboardAction title="Biblioteca" description="Consulte as entregas de projetos." icon={Library} href="/admin/library"/>
        <DashboardAction title="Instalação" description="Gerencie os softwares disponíveis." icon={Glasses} href="/admin/installation"/>
      </section>
    </div>
  );
  return (
    <div className="space-y-6">
      <DashboardHero label={isVxFinanceiro ? "Financeiro" : "Operação VX"} title="Dashboard VX" description="Visão geral e desempenho de todos os clientes." />
      <ClientSummaryGrid />
      <section className="grid gap-3 sm:grid-cols-2">
        {isVxAdmin && <DashboardAction title="Clientes" description="Gerencie as empresas cadastradas." icon={Users} href="/admin/clients"/>}
        {isVxAdmin && <DashboardAction title="Equipe" description="Gerencie os membros da equipe." icon={Users} href="/admin/team"/>}
        {isVxAdmin && <DashboardAction title="SAC" description="Acompanhe os chamados dos clientes." icon={Headphones} href="/admin/support"/>}
        {isVxFinanceiro && <DashboardAction title="Financeiro" description="Acompanhe as cobranças e mensalidades." icon={CreditCard} href="/admin/financeiro"/>}
      </section>
      <TeamActivityFeed />
    </div>
  );
}

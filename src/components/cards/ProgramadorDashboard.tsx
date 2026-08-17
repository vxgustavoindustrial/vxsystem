import { useEffect, useState } from 'react';
import { supabase } from '@/services/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Bell, CheckCircle2, Package } from 'lucide-react';
import { toast } from 'sonner';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface ProgramadorNotification {
  id: string;
  title: string;
  body: string | null;
  type: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

interface CompletedProject {
  id: string;
  client_id: string;
  title: string;
  status: string;
  updated_at: string;
  client_name: string | null;
}

interface ProgramadorDashboardData {
  unread_count: number;
  notifications: ProgramadorNotification[];
  completed_count: number;
  completed_projects: CompletedProject[];
}

// Consome o RPC get_programador_dashboard (SECURITY DEFINER, backend):
// notificacoes do proprio usuario + projetos VX finalizados. Sem modulo Clientes.
export function ProgramadorDashboard() {
  const [data, setData] = useState<ProgramadorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchDashboard() {
      try {
        setLoading(true);
        const { data, error } = await supabase.rpc('get_programador_dashboard');
        if (error) throw error;
        setData((data as ProgramadorDashboardData) || null);
      } catch (error) {
        console.error('Erro ao carregar dashboard do programador:', error);
        toast.error('Erro ao carregar o dashboard do programador.');
      } finally {
        setLoading(false);
      }
    }

    fetchDashboard();
  }, []);

  if (loading) {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <LoadingSkeleton className="h-[300px] w-full" />
        <LoadingSkeleton className="h-[300px] w-full" />
      </div>
    );
  }

  const notifications = data?.notifications || [];
  const unreadCount = data?.unread_count ?? 0;
  const completedProjects = data?.completed_projects || [];
  const completedCount = data?.completed_count ?? 0;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Notificações */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg flex items-center gap-2">
            <Bell className="w-5 h-5 text-primary" />
            Notificações
          </CardTitle>
          {unreadCount > 0 && (
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">
              {unreadCount} não lida{unreadCount > 1 ? 's' : ''}
            </span>
          )}
        </CardHeader>
        <CardContent>
          {notifications.length === 0 ? (
            <div className="text-sm text-center text-muted-foreground p-4">
              Nenhuma notificação recente.
            </div>
          ) : (
            <div className="space-y-4">
              {notifications.map((notification) => (
                <div key={notification.id} className="flex gap-4 items-start border-b pb-3 last:border-0 last:pb-0">
                  <div className="flex-1 space-y-1">
                    <p className="text-sm font-medium leading-none">
                      {notification.title}
                      {!notification.read_at && (
                        <span className="ml-2 inline-block h-2 w-2 rounded-full bg-primary" />
                      )}
                    </p>
                    {notification.body && (
                      <p className="text-sm text-muted-foreground line-clamp-1">{notification.body}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true, locale: ptBR })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Projetos Finalizados */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            Projetos Finalizados
          </CardTitle>
          <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            {completedCount} total
          </span>
        </CardHeader>
        <CardContent>
          {completedProjects.length === 0 ? (
            <div className="text-sm text-center text-muted-foreground p-4">
              Nenhum projeto finalizado ainda.
            </div>
          ) : (
            <div className="space-y-4">
              {completedProjects.map((project) => (
                <div key={project.id} className="flex gap-4 items-start border-b pb-3 last:border-0 last:pb-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                    <Package className="h-4 w-4" />
                  </div>
                  <div className="flex-1 space-y-1">
                    <p className="text-sm font-medium leading-none">{project.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {project.client_name || 'Cliente'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Atualizado {formatDistanceToNow(new Date(project.updated_at), { addSuffix: true, locale: ptBR })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
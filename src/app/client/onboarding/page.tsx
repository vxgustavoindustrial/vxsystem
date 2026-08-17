import { useEffect, useState, useCallback } from 'react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '../../../store/authStore';
import { supabase } from '../../../services/supabase';
import { OnboardingVXSteps } from '../../../modules/onboarding/components/OnboardingVXSteps';
import { CompletionScreen } from '../../../modules/onboarding/components/CompletionScreen';
import { toast } from 'sonner';
import type { Client } from '../../../types/client.types';
import { NotificationService } from '../../../services/notification.service';

// View unica: Timeline (roadmap). As views Kanban/Lista foram removidas;
// rotas antigas com ?view=kanban|list continuam renderizando a Timeline sem erro.
export function ClientOnboardingPage() {
  const { clientId } = useAuthStore();
  const [client, setClient] = useState<Client | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!clientId) return;
    setIsLoading(true);
    try {
      // Busca dados do cliente
      const { data: clientData, error: clientError } = await supabase
        .from('clients')
        .select('*')
        .eq('id', clientId)
        .single();

      if (clientError) throw clientError;
      setClient(clientData as Client);
    } catch (err: unknown) {
      console.error('Erro ao carregar dados:', err);
      toast.error('Erro ao carregar dados do onboarding.');
    } finally {
      setIsLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    loadData();

    // Marcar notificações como lidas ao entrar na página
    if (clientId) {
      NotificationService.markAsReadByType(clientId, 'task');
    }
  }, [loadData, clientId]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-zinc-500">
        <Loader2 className="w-8 h-8 animate-spin mb-4 text-blue-500" />
        <p>Carregando seu roadmap...</p>
      </div>
    );
  }

  if (client?.onboarding_completed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Estratégia Concluída" description="Todas as etapas foram finalizadas." />
        <CompletionScreen clientName={client.name || 'Cliente'} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <PageHeader
        title="Plano Estratégico"
        description="Acompanhe cada etapa da implementação dos seus serviços."
      />

      <div className="mt-6">
        <OnboardingVXSteps clientId={clientId || ''} />
      </div>
    </div>
  );
}
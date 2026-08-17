import { supabase } from '@/services/supabase';
import type { SupportTicket, SupportTicketWithClient, SupportMessage, SupportCategory } from '../types';

function toTicketWithClient(row: Record<string, unknown>): SupportTicketWithClient {
  const { client_name, ...rest } = row;
  return {
    ...(rest as unknown as SupportTicket),
    client: client_name ? { name: client_name as string } : null,
  };
}

export const SupportService = {
  async getTickets(clientId?: string) {
    if (clientId) {
      // Rota cliente: SECURITY DEFINER com validacao de propriedade no SQL
      const { data, error } = await supabase.rpc('get_my_support_tickets');
      if (error) throw error;
      return (data || []).map(toTicketWithClient) as SupportTicketWithClient[];
    }

    // Rota equipe: roteamento por categoria (vx_role) + mais recente primeiro
    const { data, error } = await supabase.rpc('get_team_support_tickets');
    if (error) throw error;
    return (data || []).map(toTicketWithClient) as SupportTicketWithClient[];
  },

  async getAllTickets() {
    return this.getTickets();
  },

  async updateTicketStatus(ticketId: string, status: SupportTicket['status']) {
    const { error } = await supabase
      .from('support_tickets')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', ticketId);

    if (error) throw error;
  },

  async getTicket(ticketId: string) {
    const { data, error } = await supabase.rpc('get_support_ticket', { p_ticket_id: ticketId });
    if (error) throw error;
    // RPC retorna table(...): PostgREST devolve array mesmo com 1 linha
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Ticket não encontrado.');
    return toTicketWithClient(row as Record<string, unknown>);
  },

  async createTicket(clientId: string, subject: string, description: string, category: SupportCategory) {
    // 1. Cria o ticket (categoria escolhida pelo cliente; roteamento e feito no backend)
    const { data: ticket, error: ticketError } = await supabase
      .from('support_tickets')
      .insert({
        client_id: clientId,
        subject,
        category,
        status: 'open',
      })
      .select()
      .single();

    if (ticketError) throw ticketError;

    // 2. Insere a primeira mensagem
    const { data: user } = await supabase.auth.getUser();
    if (user.user) {
      await supabase
        .from('support_messages')
        .insert({
          client_id: clientId,
          ticket_id: ticket.id,
          sender_id: user.user.id,
          message: description,
        });
    }

    return ticket as SupportTicket;
  },

  async getMessages(ticketId: string) {
    // RPC com validacao de propriedade (cliente/equipe) e join seguro ao profiles
    const { data, error } = await supabase.rpc('get_ticket_messages', { p_ticket_id: ticketId });
    if (error) throw error;

    return (data || []).map((row: Record<string, unknown>) => {
      const { sender_name, sender_role, sender_avatar, ...rest } = row;
      return {
        ...(rest as unknown as SupportMessage),
        sender_profile: {
          full_name: (sender_name as string) || null,
          avatar_url: (sender_avatar as string) || null,
          role: (sender_role as string) || null,
        },
      };
    }) as SupportMessage[];
  },

  async sendMessage(clientId: string, ticketId: string, message: string, attachmentUrl?: string) {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) throw new Error('Não autenticado');

    const { data, error } = await supabase
      .from('support_messages')
      .insert({
        client_id: clientId,
        ticket_id: ticketId,
        sender_id: user.user.id,
        message,
        attachment_url: attachmentUrl || null,
      })
      .select()
      .single();

    if (error) throw error;

    return data;
  },

  async markMessagesAsRead(ticketId: string) {
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) return;

    // Atualiza apenas as mensagens cujo sender não é o atual user (para cliente, lê das agencias)
    const { error } = await supabase
      .from('support_messages')
      .update({ read_at: new Date().toISOString() })
      .eq('ticket_id', ticketId)
      .is('read_at', null)
      .neq('sender_id', user.user.id);

    if (error) console.error('Erro ao marcar como lido:', error);
  }
};
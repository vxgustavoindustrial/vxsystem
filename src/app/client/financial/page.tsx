import { useEffect, useState, useCallback, useMemo } from "react";
import { supabase } from "@/services/supabase";
import { PageHeader } from "@/components/ui/PageHeader";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  FileText, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  MessageSquare, 
  StickyNote,
  Wallet,
  ReceiptText,
} from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { type FinancialInvoice } from "@/types/general.types";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter,
  DialogDescription
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { openDocumentFile } from "@/services/privateFiles";

interface InvoiceSummary {
  total_paid: number;
  total_open: number;
  count_paid: number;
  count_open: number;
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
};

export function ClientFinancialPage() {
  const { clientId } = useAuth();
  const [invoices, setInvoices] = useState<FinancialInvoice[]>([]);
  const [summary, setSummary] = useState<InvoiceSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Modal states
  const [selectedInvoice, setSelectedInvoice] = useState<FinancialInvoice | null>(null);
  const [isDisputeOpen, setIsDisputeOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [tempText, setTempText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const fetchInvoices = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);

    const [invoicesResult, summaryResult] = await Promise.all([
      supabase
        .from('financial_invoices')
        .select('*')
        .eq('client_id', clientId)
        .order('due_date', { ascending: false }),
      supabase.rpc('get_invoice_summary'),
    ]);

    if (invoicesResult.error) {
      console.error("Erro ao buscar faturas:", invoicesResult.error);
    } else {
      setInvoices(invoicesResult.data || []);
    }

    // RPC do backend (SECURITY DEFINER): somatorio pagas vs em aberto.
    // Fallback: computa do proprio resultado caso o RPC falhe.
    if (summaryResult.error) {
      console.error("Erro ao buscar resumo de faturas:", summaryResult.error);
      const all = invoicesResult.data || [];
      const paid = all.filter(i => i.status === 'paid');
      const open = all.filter(i => i.status !== 'paid' && i.status !== 'cancelled');
      setSummary({
        total_paid: paid.reduce((acc, i) => acc + Number(i.amount || 0), 0),
        total_open: open.reduce((acc, i) => acc + Number(i.amount || 0), 0),
        count_paid: paid.length,
        count_open: open.length,
      });
    } else {
      // RPC retorna table(...): PostgREST devolve array mesmo com 1 linha
      const raw = summaryResult.data;
      const row = (Array.isArray(raw) ? raw[0] : raw) as InvoiceSummary | null;
      setSummary(row || { total_paid: 0, total_open: 0, count_paid: 0, count_open: 0 });
    }

    setLoading(false);
  }, [clientId]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (mounted) await fetchInvoices();
    })();
    return () => { mounted = false; };
  }, [fetchInvoices]);

  const openInvoices = useMemo(
    () => invoices.filter(i => i.status !== 'paid' && i.status !== 'cancelled'),
    [invoices]
  );
  const paidInvoices = useMemo(
    () => invoices.filter(i => i.status === 'paid'),
    [invoices]
  );

  const reportPayment = async (invoiceId: string) => {
    setSubmitting(true);
    const { error } = await supabase.rpc('report_my_invoice_payment', {
      p_invoice_id: invoiceId,
    });

    if (error) {
      toast.error("Erro ao informar pagamento.");
    } else {
      toast.success("Pagamento informado. A equipe VX fará a confirmação.");
      fetchInvoices();
    }
    setSubmitting(false);
  };

  const submitFeedback = async (invoiceId: string, feedback: { notes?: string; dispute?: string }) => {
    setSubmitting(true);
    const { error } = await supabase.rpc('submit_my_invoice_feedback', {
      p_invoice_id: invoiceId,
      p_client_notes: feedback.notes ?? null,
      p_dispute_message: feedback.dispute ?? null,
    });

    if (error) {
      toast.error("Erro ao enviar mensagem sobre a fatura.");
    } else {
      toast.success("Mensagem enviada com sucesso!");
      fetchInvoices();
      setIsDisputeOpen(false);
      setIsNotesOpen(false);
    }
    setSubmitting(false);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'paid': return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      case 'overdue': return <AlertCircle className="h-5 w-5 text-red-500" />;
      case 'disputed': return <MessageSquare className="h-5 w-5 text-orange-500" />;
      default: return <Clock className="h-5 w-5 text-amber-500" />;
    }
  };

  const renderInvoiceCard = (invoice: FinancialInvoice) => (
    <Card key={invoice.id} className={`overflow-hidden hover:border-primary/30 transition-colors ${invoice.status === 'disputed' ? 'border-orange-500/30 bg-orange-500/5' : ''}`}>
      <CardContent className="p-0">
        <div className="flex flex-col md:flex-row items-center p-6 gap-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted">
            {getStatusIcon(invoice.status)}
          </div>

          <div className="flex-1 text-center md:text-left space-y-1">
            <div className="flex items-center gap-2 justify-center md:justify-start">
              <h3 className="font-bold text-lg text-foreground">{invoice.title || "Fatura VX"}</h3>
              {invoice.client_notes && <StickyNote className="h-4 w-4 text-primary opacity-50" />}
            </div>
            <p className="text-sm text-muted-foreground">{invoice.description || "Pagamento referente a serviços de agência."}</p>
            <div className="flex flex-wrap justify-center md:justify-start gap-3 mt-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
               <span className="bg-muted px-2 py-1 rounded border border-border/50">
                 Vence em: {format(new Date(invoice.due_date), "dd/MM/yyyy")}
               </span>
               <span className="bg-muted px-2 py-1 rounded border border-border/50">
                 Categoria: {invoice.category === 'ads' ? 'Tráfego Pago' : 'Mão de Obra'}
               </span>
            </div>
          </div>

          <div className="flex flex-col items-center md:items-end gap-2">
            <div className="text-2xl font-black text-foreground">
              {formatCurrency(invoice.amount)}
            </div>
            <StatusBadge status={invoice.status} />
          </div>

          <div className="flex flex-wrap md:flex-nowrap gap-2 justify-center">
            {invoice.status !== 'paid' && invoice.status !== 'payment_reported' && (
              <Button 
                variant="default" 
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => reportPayment(invoice.id)}
                disabled={submitting}
              >
                <CheckCircle2 className="mr-2 h-4 w-4" /> Informar Pagamento
              </Button>
            )}

            {invoice.boleto_line && <Button variant="outline" size="sm" onClick={()=>void navigator.clipboard.writeText(invoice.boleto_line!).then(()=>toast.success("Linha digitável copiada"),()=>toast.error("Não foi possível copiar"))}>Copiar linha digitável</Button>}
            {invoice.file_url && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await openDocumentFile(invoice.file_url!);
                  } catch {
                    toast.error("Não foi possível abrir o arquivo.");
                  }
                }}
              >
                  <FileText className="mr-2 h-4 w-4" /> Visualizar
              </Button>
            )}

            <Button 
              variant="outline" 
              size="sm"
              onClick={() => {
                setSelectedInvoice(invoice);
                setTempText(invoice.dispute_message || "");
                setIsDisputeOpen(true);
              }}
            >
              <MessageSquare className="mr-2 h-4 w-4" /> Questionar
            </Button>

            <Button 
              variant="ghost" 
              size="sm"
              onClick={() => {
                setSelectedInvoice(invoice);
                setTempText(invoice.client_notes || "");
                setIsNotesOpen(true);
              }}
            >
              <StickyNote className="mr-2 h-4 w-4" /> Notas
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageHeader 
        title="Financeiro" 
        description="Acompanhe suas faturas, boletos e histórico de pagamentos." 
      />

      {loading ? (
        <LoadingSkeleton className="h-[300px] w-full" />
      ) : invoices.length > 0 ? (
        <>
          {/* Somatórios: pagas vs em aberto */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/20 dark:to-slate-950 border-emerald-100 dark:border-emerald-900/30">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground font-medium">Pagas</p>
                    <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                      {formatCurrency(summary?.total_paid ?? 0)}
                    </p>
                  </div>
                  <div className="text-right">
                    <CheckCircle2 className="h-8 w-8 text-emerald-500 ml-auto" />
                    <p className="text-xs text-muted-foreground mt-1">{summary?.count_paid ?? 0} boleto(s) pago(s)</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/20 dark:to-slate-950 border-amber-100 dark:border-amber-900/30">
              <CardContent className="p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground font-medium">Em aberto</p>
                    <p className="text-2xl font-bold text-amber-700 dark:text-amber-300">
                      {formatCurrency(summary?.total_open ?? 0)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Wallet className="h-8 w-8 text-amber-500 ml-auto" />
                    <p className="text-xs text-muted-foreground mt-1">{summary?.count_open ?? 0} boleto(s) em aberto</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Mensalidades em aberto */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <ReceiptText className="h-5 w-5 text-amber-500" />
              <h2 className="text-lg font-bold text-foreground">
                Em aberto ({openInvoices.length})
              </h2>
            </div>
            {openInvoices.length > 0 ? (
              <div className="grid gap-4">
                {openInvoices.map(renderInvoiceCard)}
              </div>
            ) : (
              <div className="flex items-center justify-center border-2 border-dashed rounded-lg p-8 text-center bg-muted/20">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mr-3" />
                <p className="text-sm text-muted-foreground">
                  Nenhum boleto em aberto. Você está em dia!
                </p>
              </div>
            )}
          </div>

          {/* Mensalidades pagas */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              <h2 className="text-lg font-bold text-foreground">
                Pagas ({paidInvoices.length})
              </h2>
            </div>
            {paidInvoices.length > 0 ? (
              <div className="grid gap-4">
                {paidInvoices.map(renderInvoiceCard)}
              </div>
            ) : (
              <div className="flex items-center justify-center border-2 border-dashed rounded-lg p-8 text-center bg-muted/20">
                <Clock className="h-8 w-8 text-muted-foreground mr-3" />
                <p className="text-sm text-muted-foreground">
                  Nenhuma mensalidade paga registrada ainda.
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-12 text-center bg-muted/20">
          <FileText className="h-12 w-12 text-muted-foreground mb-4 opacity-30" />
          <h3 className="text-xl font-bold">Nenhuma fatura encontrada</h3>
          <p className="text-muted-foreground max-w-sm mt-2">
            Você ainda não possui faturas ou boletos pendentes. Quando a agência enviar, eles aparecerão aqui.
          </p>
        </div>
      )}

      {/* Modal de Questionamento */}
      <Dialog open={isDisputeOpen} onOpenChange={setIsDisputeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Questionar Fatura</DialogTitle>
            <DialogDescription>
              Descreva o motivo do seu questionamento ou dúvida sobre esta fatura. Nossa equipe entrará em contato.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Textarea 
              placeholder="Digite aqui sua mensagem..."
              value={tempText}
              onChange={(e) => setTempText(e.target.value)}
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDisputeOpen(false)}>Cancelar</Button>
            <Button 
              className="bg-orange-600 hover:bg-orange-700"
              disabled={submitting || !tempText.trim()}
              onClick={() => submitFeedback(selectedInvoice!.id, { dispute: tempText })}
            >
              Enviar Questionamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Notas */}
      <Dialog open={isNotesOpen} onOpenChange={setIsNotesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Notas do Cliente</DialogTitle>
            <DialogDescription>
              Adicione observações internas ou informações extras sobre esta fatura.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Textarea 
              placeholder="Ex: Já agendei para o dia 05..."
              value={tempText}
              onChange={(e) => setTempText(e.target.value)}
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsNotesOpen(false)}>Cancelar</Button>
            <Button 
              disabled={submitting}
              onClick={() => submitFeedback(selectedInvoice!.id, { notes: tempText })}
            >
              Salvar Notas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
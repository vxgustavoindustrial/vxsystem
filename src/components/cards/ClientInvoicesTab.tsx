import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/services/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/LoadingSkeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CheckCircle2, Clock, FileText, Wallet } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { openDocumentFile } from "@/services/privateFiles";
import type { FinancialInvoice } from "@/types/general.types";

interface InvoiceSummary {
  total_paid: number;
  total_open: number;
  count_paid: number;
  count_open: number;
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
};

// Aba de mensalidades dentro do cliente (admin): boletos do cliente com
// vencimento, status pago/em aberto e somatorios via RPC get_invoice_summary.
export function ClientInvoicesTab({ clientId }: { clientId: string }) {
  const { isVxAdmin } = useAuth();
  const [invoices, setInvoices] = useState<FinancialInvoice[]>([]);
  const [summary, setSummary] = useState<InvoiceSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchInvoices = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);

    const [invoicesResult, summaryResult] = await Promise.all([
      supabase
        .from("financial_invoices")
        .select("*")
        .eq("client_id", clientId)
        .order("due_date", { ascending: false }),
      supabase.rpc("get_invoice_summary", { p_client_id: clientId }),
    ]);

    if (invoicesResult.error) {
      console.error("Erro ao buscar faturas:", invoicesResult.error);
    } else {
      setInvoices(invoicesResult.data || []);
    }

    // Fallback: computa do proprio resultado caso o RPC falhe
    if (summaryResult.error) {
      console.error("Erro ao buscar resumo de faturas:", summaryResult.error);
      const all = invoicesResult.data || [];
      const paid = all.filter(i => i.status === "paid");
      const open = all.filter(i => i.status !== "paid" && i.status !== "cancelled");
      setSummary({
        total_paid: paid.reduce((acc, i) => acc + Number(i.amount || 0), 0),
        total_open: open.reduce((acc, i) => acc + Number(i.amount || 0), 0),
        count_paid: paid.length,
        count_open: open.length,
      });
    } else {
      const row = summaryResult.data as unknown as InvoiceSummary | null;
      setSummary(row || { total_paid: 0, total_open: 0, count_paid: 0, count_open: 0 });
    }

    setLoading(false);
  }, [clientId]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  const openInvoices = useMemo(
    () => invoices.filter(i => i.status !== "paid" && i.status !== "cancelled"),
    [invoices]
  );
  const paidInvoices = useMemo(
    () => invoices.filter(i => i.status === "paid"),
    [invoices]
  );

  const handleMarkAsPaid = async (invoiceId: string) => {
    const { error } = await supabase
      .from("financial_invoices")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", invoiceId);

    if (error) {
      toast.error("Erro ao atualizar pagamento.");
    } else {
      toast.success("Pagamento confirmado!");
      fetchInvoices();
    }
  };

  const renderInvoiceRow = (invoice: FinancialInvoice) => (
    <Card key={invoice.id} className="overflow-hidden">
      <CardContent className="p-0">
        <div className="flex flex-col md:flex-row items-center p-5 gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
            {invoice.status === "paid"
              ? <CheckCircle2 className="h-5 w-5 text-green-500" />
              : <Clock className="h-5 w-5 text-amber-500" />}
          </div>

          <div className="flex-1 text-center md:text-left space-y-1">
            <h4 className="font-bold text-foreground">{invoice.title || "Fatura VX"}</h4>
            <p className="text-sm text-muted-foreground">{invoice.description || "Pagamento referente a serviços de agência."}</p>
            <span className="inline-block bg-muted px-2 py-0.5 rounded border border-border/50 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Vence em: {format(new Date(invoice.due_date), "dd/MM/yyyy")}
            </span>
          </div>

          <div className="flex flex-col items-center md:items-end gap-2">
            <div className="text-xl font-black text-foreground">{formatCurrency(invoice.amount)}</div>
            <StatusBadge status={invoice.status} />
          </div>

          <div className="flex flex-wrap gap-2 justify-center">
            {isVxAdmin && invoice.status !== "paid" && (
              <Button variant="outline" size="sm" onClick={() => handleMarkAsPaid(invoice.id)}>
                <CheckCircle2 className="mr-2 h-4 w-4" /> Pago
              </Button>
            )}
            {invoice.file_url && (
              <Button
                variant="ghost"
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
          </div>
        </div>
      </CardContent>
    </Card>
  );

  if (loading) {
    return <LoadingSkeleton className="h-[300px] w-full" />;
  }

  return (
    <div className="space-y-6">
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

      {invoices.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-2 border-dashed rounded-3xl p-12 text-center bg-muted/20">
          <FileText className="h-10 w-10 text-muted-foreground mb-4 opacity-30" />
          <h3 className="text-lg font-bold">Nenhuma fatura para este cliente</h3>
          <p className="text-muted-foreground max-w-sm mt-2">
            Os boletos deste cliente aparecerão aqui após a criação em Gestão Financeira.
          </p>
        </div>
      ) : (
        <>
          {/* Em aberto */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-foreground">Em aberto ({openInvoices.length})</h3>
            {openInvoices.length > 0 ? (
              <div className="grid gap-3">{openInvoices.map(renderInvoiceRow)}</div>
            ) : (
              <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-6 text-center">
                Nenhum boleto em aberto. Cliente em dia!
              </p>
            )}
          </div>

          {/* Pagas */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-foreground">Pagas ({paidInvoices.length})</h3>
            {paidInvoices.length > 0 ? (
              <div className="grid gap-3">{paidInvoices.map(renderInvoiceRow)}</div>
            ) : (
              <p className="text-sm text-muted-foreground rounded-xl border border-dashed p-6 text-center">
                Nenhuma mensalidade paga registrada ainda.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
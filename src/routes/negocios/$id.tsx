import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, QueryState } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge } from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineTextarea, InlineBadgeSelect } from "@/components/InlineEdit";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { STATUS_NEGOCIO, TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS } from "@/lib/crm/constants";
import { formatMoeda } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";

export const Route = createFileRoute("/negocios/$id")({ component: NegocioDetailPage });

type Negocio = {
  id: string; nome: string; empresa_id: string | null; responsavel_id: string | null;
  status: string; produto: string; tipo_venda: string | null;
  quantidade_licencas: number | null; tipo_licenca: string | null;
  periodo_contratado: string | null; duracao_meses: number | null;
  valor_licenca: number | null; valor_total: number | null; moeda: string;
  inclui_suporte: boolean; inclui_treinamento: boolean; inclui_consultoria: boolean;
  data_envio_proposta: string | null; data_prevista_fechamento: string | null;
  proximo_followup: string | null; probabilidade: number | null;
  observacoes: string | null; link_proposta: string | null; motivo_perda: string | null;
};
type Empresa = { id: string; nome: string };
type Contato = { id: string; nome: string; empresa_id: string | null };
type Responsavel = { id: string; nome: string };

function NegocioDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();

  const { data: negocio, isLoading, isError, error: negocioError } = useQuery({
    queryKey: ["negocio", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios").select("*").eq("id", id).single();
      if (error) throw error;
      return data as Negocio;
    },
  });
  if (isError && import.meta.env.DEV) console.error("[Negócio] falha ao carregar:", negocioError);
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: contatos = [] } = useQuery({
    // Mesma chave usada em Tarefas/Interações/lista de negócios — mesmo select
    // (id+nome+empresa_id), cache reaproveitado com segurança entre essas telas.
    queryKey: ["contatos-dropdown-com-empresa"],
    // fetchAllRows pagina em lotes de 1000 — select direto sem range ficaria
    // truncado no limite padrão do PostgREST (a base já tem quase 3000 contatos).
    queryFn: async () => {
      const rows = await fetchAllRows<Contato>("contatos", "id,nome,empresa_id");
      return rows.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const { data: contatoIds = [] } = useQuery({
    queryKey: ["negocio-contatos", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios_contatos").select("contato_id").eq("negocio_id", id);
      if (error) throw error;
      return (data as { contato_id: string }[]).map((r) => r.contato_id);
    },
  });

  const empresaMap = Object.fromEntries(empresas.map((e) => [e.id, e.nome]));
  const contatoMap = Object.fromEntries(contatos.map((c) => [c.id, c.nome]));

  const fieldMut = useMutation({
    mutationFn: async (patch: Partial<Negocio>) => {
      const { error } = await supabase.from("negocios").update(patch as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["negocio", id] });
      qc.invalidateQueries({ queryKey: ["negocios"] });
      toast.success("Salvo");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const contatosMut = useMutation({
    mutationFn: async (nextIds: string[]) => {
      await supabase.from("negocios_contatos").delete().eq("negocio_id", id);
      if (nextIds.length > 0) {
        const { error } = await supabase.from("negocios_contatos").insert(nextIds.map((contato_id) => ({ negocio_id: id, contato_id })) as never);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["negocio-contatos", id] });
      qc.invalidateQueries({ queryKey: ["negocios-contatos"] });
      toast.success("Contatos envolvidos atualizados");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || isError || !negocio) {
    return (
      <PageShell>
        <QueryState
          isLoading={isLoading} isError={isError} isEmpty={!isLoading && !isError && !negocio}
          errorLabel="Erro ao carregar este negócio — verifique sua conexão e atualize a página."
          emptyLabel="Negócio não encontrado."
        />
      </PageShell>
    );
  }

  const contatosDaEmpresa = negocio.empresa_id ? contatos.filter((c) => c.empresa_id === negocio.empresa_id) : contatos;
  const toggleContato = (cid: string) => {
    const next = contatoIds.includes(cid) ? contatoIds.filter((c) => c !== cid) : [...contatoIds, cid];
    contatosMut.mutate(next);
  };
  const vencido = negocio.proximo_followup && new Date(negocio.proximo_followup) < new Date();

  return (
    <PageShell>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Button variant="ghost" size="icon" asChild><Link to="/negocios"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <h1 className="text-xl font-semibold">{negocio.nome}</h1>
        <InlineBadgeSelect
          value={negocio.status}
          options={STATUS_NEGOCIO}
          renderBadge={(v) => <StatusBadge value={v} />}
          onSave={(v) => fieldMut.mutate({ status: v })}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Dados principais</CardTitle></CardHeader>
          <CardContent className="text-sm space-y-2">
            <Field label="Empresa">
              <InlineSelect
                value={negocio.empresa_id ?? ""}
                placeholder="Selecionar"
                options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                onSave={(v) => fieldMut.mutate({ empresa_id: v })}
              />
            </Field>
            <Field label="Tipo de venda">
              <InlineSelect
                value={negocio.tipo_venda ?? ""}
                placeholder="Selecionar"
                options={TIPO_VENDA.map((s) => ({ value: s, label: s }))}
                onSave={(v) => fieldMut.mutate({ tipo_venda: v })}
              />
            </Field>
            <Field label="Tipo de licença/plano">
              <InlineText value={negocio.tipo_licenca} onSave={(v) => fieldMut.mutate({ tipo_licenca: v || null })} />
            </Field>
            <Field label="Quantidade de licenças">
              <InlineText value={negocio.quantidade_licencas != null ? String(negocio.quantidade_licencas) : null} onSave={(v) => fieldMut.mutate({ quantidade_licencas: v ? Number(v) : null })} />
            </Field>
            <Field label="Período contratado">
              <InlineSelect
                value={negocio.periodo_contratado ?? ""}
                placeholder="Selecionar"
                options={PERIODO_CONTRATADO.map((s) => ({ value: s, label: s }))}
                onSave={(v) => fieldMut.mutate({ periodo_contratado: v })}
              />
            </Field>
            <Field label="Duração (meses)">
              <InlineText value={negocio.duracao_meses != null ? String(negocio.duracao_meses) : null} onSave={(v) => fieldMut.mutate({ duracao_meses: v ? Number(v) : null })} />
            </Field>
            <Field label="Valor por licença">
              <InlineText value={negocio.valor_licenca != null ? String(negocio.valor_licenca) : null} onSave={(v) => fieldMut.mutate({ valor_licenca: v ? Number(v) : null })} />
            </Field>
            <Field label="Valor total">
              <InlineText value={negocio.valor_total != null ? String(negocio.valor_total) : null} onSave={(v) => fieldMut.mutate({ valor_total: v ? Number(v) : null })} />
            </Field>
            <Field label="Moeda">
              <InlineSelect
                value={negocio.moeda}
                options={MOEDAS.map((m) => ({ value: m, label: m }))}
                onSave={(v) => fieldMut.mutate({ moeda: v })}
              />
            </Field>
            <Field label="Probabilidade (%)">
              <InlineText value={negocio.probabilidade != null ? String(negocio.probabilidade) : null} onSave={(v) => fieldMut.mutate({ probabilidade: v ? Number(v) : null })} />
            </Field>
            <Field label="Responsável">
              <InlineSelect
                value={negocio.responsavel_id ?? "none"}
                options={[{ value: "none", label: "—" }, ...responsaveis.map((r) => ({ value: r.id, label: r.nome }))]}
                onSave={(v) => fieldMut.mutate({ responsavel_id: v === "none" ? null : v })}
              />
            </Field>
            <Field label="Data de envio da proposta">
              <InlineText type="date" value={negocio.data_envio_proposta} onSave={(v) => fieldMut.mutate({ data_envio_proposta: v || null })} />
            </Field>
            <Field label="Previsão de fechamento">
              <InlineText type="date" value={negocio.data_prevista_fechamento} onSave={(v) => fieldMut.mutate({ data_prevista_fechamento: v || null })} />
            </Field>
            <Field label="Próximo follow-up">
              <InlineText
                type="date"
                value={negocio.proximo_followup}
                valueClassName={vencido ? "text-destructive font-medium" : ""}
                onSave={(v) => fieldMut.mutate({ proximo_followup: v || null })}
              />
            </Field>
            <Field label="Link da proposta">
              <InlineText value={negocio.link_proposta} onSave={(v) => fieldMut.mutate({ link_proposta: v || null })} />
            </Field>
            {negocio.status === "Perdida" && (
              <Field label="Motivo da perda">
                <InlineText value={negocio.motivo_perda} onSave={(v) => fieldMut.mutate({ motivo_perda: v || null })} />
              </Field>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Resumo</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-1">
              <div className="text-2xl font-semibold text-primary">{formatMoeda(negocio.valor_total, negocio.moeda)}</div>
              <div className="text-muted-foreground">
                {negocio.quantidade_licencas ?? "—"} licença(s)
                {negocio.duracao_meses ? ` · ${negocio.duracao_meses} meses` : ""}
                {negocio.periodo_contratado ? ` · ${negocio.periodo_contratado}` : ""}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {negocio.inclui_suporte && <span className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">Suporte incluso</span>}
                {negocio.inclui_treinamento && <span className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">Treinamento incluso</span>}
                {negocio.inclui_consultoria && <span className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">Consultoria/modelagem inclusa</span>}
              </div>
              <div className="flex flex-wrap gap-4 pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={negocio.inclui_suporte} onCheckedChange={(c) => fieldMut.mutate({ inclui_suporte: !!c })} /> Suporte
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={negocio.inclui_treinamento} onCheckedChange={(c) => fieldMut.mutate({ inclui_treinamento: !!c })} /> Treinamento
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={negocio.inclui_consultoria} onCheckedChange={(c) => fieldMut.mutate({ inclui_consultoria: !!c })} /> Consultoria
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Contatos envolvidos</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2">
              {contatoIds.length === 0 && <div className="text-muted-foreground">Nenhum contato vinculado.</div>}
              {contatoIds.map((cid) => (
                <div key={cid}>
                  <Link to="/contatos/$id" params={{ id: cid }} className="hover:underline hover:text-accent">{contatoMap[cid] ?? "—"}</Link>
                </div>
              ))}
              <div className="border rounded-md p-2 max-h-40 overflow-y-auto space-y-1 mt-2">
                {contatosDaEmpresa.length === 0 && <div className="text-xs text-muted-foreground">Nenhum contato disponível para esta empresa.</div>}
                {contatosDaEmpresa.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={contatoIds.includes(c.id)} onCheckedChange={() => toggleContato(c.id)} />
                    {c.nome}
                  </label>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle className="text-base">Observações</CardTitle></CardHeader>
        <CardContent className="text-sm">
          <InlineTextarea value={negocio.observacoes} onSave={(v) => fieldMut.mutate({ observacoes: v || null })} />
        </CardContent>
      </Card>
    </PageShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-4 border-b pb-1.5 last:border-0 last:pb-0">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="text-right min-w-0">{children}</span>
    </div>
  );
}

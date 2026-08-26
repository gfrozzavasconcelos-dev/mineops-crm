import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, QueryState } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge } from "@/components/StatusBadge";
import { InlineText, InlineSelect, InlineTextarea, InlineBadgeSelect, InlineMultiSelect } from "@/components/InlineEdit";
import { MOTIVOS_PERDA, MOTIVO_PERDA_LABEL } from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos, protegerPatchPrazoNegocios, PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { STATUS_NEGOCIO, TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { formatMoeda, mensagemErroAmigavel } from "@/lib/crm/format";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import {
  QUERY_KEY_NEGOCIO_CONTATOS, queryKeyNegocioContatos, substituirVinculosNegocioContato,
} from "@/lib/crm/negocioContatos";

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
  perda_motivos: string[] | null;
  proxima_acao?: string | null;
  prioridade?: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

function NegocioDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [perdaPendente, setPerdaPendente] = useState(false);

  const { data: negocio, isLoading, isError, isRefetching, refetch, error: negocioError } = useQuery({
    queryKey: ["negocio", id],
    queryFn: async () => {
      // Colunas explícitas (achado da auditoria global) — mesmo padrão já
      // usado no restante deste arquivo e na listagem em negocios/index.tsx.
      const { data, error } = await supabase
        .from("negocios")
        .select(
          "id,nome,empresa_id,responsavel_id,status,produto,tipo_venda,quantidade_licencas,tipo_licenca,periodo_contratado,duracao_meses,valor_licenca,valor_total,moeda,inclui_suporte,inclui_treinamento,inclui_consultoria,data_envio_proposta,data_prevista_fechamento,proximo_followup,probabilidade,observacoes,link_proposta,motivo_perda,perda_motivos,proxima_acao,prioridade",
        )
        .eq("id", id)
        .single();
      if (error) throw error;
      return data as Negocio;
    },
  });
  if (isError && import.meta.env.DEV) console.error("[Negócio] falha ao carregar:", negocioError);
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  // Embed via FK negocios_contatos.contato_id -> contatos.id — evita carregar a base
  // inteira de contatos só para mostrar o nome dos contatos já vinculados (Rodada 4).
  const { data: contatosVinculados = [] } = useQuery({
    queryKey: queryKeyNegocioContatos(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("negocios_contatos")
        .select("contato:contatos(id,nome,linkedin,fonte)")
        .eq("negocio_id", id);
      if (error) throw error;
      return (data as unknown as { contato: { id: string; nome: string; linkedin: string | null; fonte: string | null } | null }[])
        .map((r) => r.contato)
        .filter((c): c is { id: string; nome: string; linkedin: string | null; fonte: string | null } => !!c);
    },
  });
  const contatoIds = contatosVinculados.map((c) => c.id);

  // Lista de contatos disponíveis para vincular, restrita à empresa do negócio — não
  // carrega mais a base inteira de contatos para filtrar no cliente (Rodada 4, Parte 7).
  const { data: contatosDaEmpresa = [], isLoading: carregandoContatosEmpresa } = useQuery({
    queryKey: ["negocio-dialog-contatos-empresa", negocio?.empresa_id ?? null],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome")
        .eq("empresa_id", negocio!.empresa_id as string)
        .order("nome")
        .limit(200);
      if (error) throw error;
      return data as { id: string; nome: string }[];
    },
    enabled: !!negocio?.empresa_id,
  });

  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );

  const fieldMut = useMutation({
    mutationFn: async (patch: Partial<Negocio>) => {
      // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
      // operacional): quando o patch inclui `status`, delega inteiramente à
      // RPC crm_transicao_status_negocio (migration 20260825200000,
      // homologada contra o banco real) — CAS em negocios.status + INSERT em
      // historico_transicoes_negocio na mesma transação. Antes, a troca de
      // status por aqui não tinha NENHUMA trava de concorrência — achado
      // real desta auditoria. Demais campos (valor, prazo, checkboxes etc.)
      // continuam UPDATE comum, sem CAS/histórico (nunca foram uma
      // transição).
      if (patch.status !== undefined) {
        const { status: statusNovo, motivo_perda, perda_motivos, proximo_followup, ...resto } = patch;
        const atualizarPerda = motivo_perda !== undefined || perda_motivos !== undefined;
        const { data, error } = await supabase.rpc("crm_transicao_status_negocio", {
          p_negocio_id: id,
          p_status_anterior: negocio!.status,
          p_status_novo: statusNovo!,
          p_atualizar_perda: atualizarPerda,
          p_motivo_perda: motivo_perda ?? undefined,
          p_perda_motivos: perda_motivos ?? undefined,
          p_empresa_id: negocio!.empresa_id ?? undefined,
          p_responsavel_id: negocio!.responsavel_id ?? undefined,
          p_origem_alteracao: "pagina_negocio",
        });
        if (error) throw error;
        if (!(data as { ok?: boolean } | null)?.ok) {
          throw new Error("Este negócio já foi atualizado por outra ação — atualize a tela antes de tentar de novo.");
        }
        // proximo_followup é agendamento incidental (nunca parte da
        // transição de status em si) — fora do escopo atômico acima.
        const restoComFollowup = proximo_followup !== undefined ? { ...resto, proximo_followup } : resto;
        if (Object.keys(restoComFollowup).length > 0) {
          const { error: erroResto } = await supabase
            .from("negocios")
            .update(protegerPatchPrazoNegocios(restoComFollowup) as never)
            .eq("id", id);
          if (erroResto) throw erroResto;
        }
        return;
      }
      const clean = protegerPatchPrazoNegocios(protegerPatchPerdaMotivos(patch));
      const { error } = await supabase.from("negocios").update(clean as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["negocio", id] });
      qc.invalidateQueries({ queryKey: ["negocios"] });
      // Achado desta auditoria: edições na página individual do negócio (status,
      // proximo_followup etc.) não invalidavam o Dashboard — ver mesma correção em
      // negocios/index.tsx.
      qc.invalidateQueries({ queryKey: ["dashboard", "negocios"] });
      qc.invalidateQueries({ queryKey: ["negocios-por-empresa"] });
      // Editar aqui pode mudar status/valor — os cards de /negocios (agregados
      // server-side) precisam refletir isso, não só a lista (achado desta migração).
      qc.invalidateQueries({ queryKey: ["negocios-stats"] });
      // proxima_acao/proximo_followup/prioridade afetam a central de Atividades —
      // chave estreitada (achado da auditoria de performance).
      qc.invalidateQueries({ queryKey: ["atividades", "negocios"] });
      toast.success("Salvo");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração.")),
  });

  const contatosMut = useMutation({
    mutationFn: async (nextIds: string[]) => {
      await substituirVinculosNegocioContato(supabase, id, nextIds);
    },
    onSuccess: () => {
      // Prefixo único (sem mais nada depois) invalida tanto esta página
      // quanto a listagem de /negocios — mesmo prefixo usado nas duas telas
      // (ver src/lib/crm/negocioContatos.ts).
      qc.invalidateQueries({ queryKey: [QUERY_KEY_NEGOCIO_CONTATOS] });
      toast.success("Contatos envolvidos atualizados");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar os contatos envolvidos.")),
  });

  if (isLoading || isError || !negocio) {
    return (
      <PageShell>
        <QueryState
          isLoading={isLoading} isError={isError} isEmpty={!isLoading && !isError && !negocio}
          errorLabel="Erro ao carregar este negócio — verifique sua conexão e atualize a página."
          emptyLabel="Negócio não encontrado."
          onRetry={() => refetch()} isRetrying={isRefetching}
        />
      </PageShell>
    );
  }

  const toggleContato = (cid: string) => {
    const next = contatoIds.includes(cid) ? contatoIds.filter((c) => c !== cid) : [...contatoIds, cid];
    contatosMut.mutate(next);
  };
  const vencido = negocio.proximo_followup && new Date(negocio.proximo_followup) < new Date();

  return (
    <PageShell>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Button variant="ghost" size="icon" aria-label="Voltar" asChild><Link to="/negocios"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <h1 className="text-xl font-semibold">{negocio.nome}</h1>
        <InlineBadgeSelect
          value={negocio.status}
          options={STATUS_NEGOCIO}
          renderBadge={(v) => <StatusBadge value={v} />}
          disabled={fieldMut.isPending}
          ariaLabel="Alterar status do negócio"
          onSave={(v) => {
            if (v === "Perdida") setPerdaPendente(true);
            else fieldMut.mutate({ status: v });
          }}
        />
      </div>

      <MotivoPerdaDialog
        open={perdaPendente}
        pending={fieldMut.isPending}
        entidade="negócio"
        onCancel={() => setPerdaPendente(false)}
        onConfirm={(motivos, observacao, followupData) => {
          // Só fecha no onSuccess (achado da auditoria global).
          fieldMut.mutate(
            {
              status: "Perdida",
              perda_motivos: motivos,
              motivo_perda: observacao,
              ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
            },
            { onSuccess: () => setPerdaPendente(false) },
          );
        }}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Dados principais</CardTitle></CardHeader>
          <CardContent className="text-sm space-y-2">
            <Field label="Empresa">
              <InlineSelect
                value={negocio.empresa_id ?? ""}
                placeholder="Selecionar"
                options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                ariaLabel="Alterar empresa"
                onSave={(v) => fieldMut.mutate({ empresa_id: v })}
              />
            </Field>
            <Field label="Tipo de venda">
              <InlineSelect
                value={negocio.tipo_venda ?? ""}
                placeholder="Selecionar"
                options={TIPO_VENDA.map((s) => ({ value: s, label: s }))}
                ariaLabel="Alterar tipo de venda"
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
                ariaLabel="Alterar período contratado"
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
                ariaLabel="Alterar moeda"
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
                ariaLabel="Alterar responsável"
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
            {PRAZO_OPORTUNIDADES_DISPONIVEL && (
              <>
                <Field label="Próxima ação">
                  <InlineText value={negocio.proxima_acao ?? null} placeholder="—" onSave={(v) => fieldMut.mutate({ proxima_acao: v || null })} />
                </Field>
                <Field label="Prioridade">
                  <InlineSelect
                    value={negocio.prioridade ?? "Média"}
                    options={PRIORIDADE_EMPRESA.map((p) => ({ value: p, label: p }))}
                    ariaLabel="Alterar prioridade"
                    onSave={(v) => fieldMut.mutate({ prioridade: v })}
                  />
                </Field>
              </>
            )}
            <Field label="Link da proposta">
              <InlineText value={negocio.link_proposta} onSave={(v) => fieldMut.mutate({ link_proposta: v || null })} />
            </Field>
            {negocio.status === "Perdida" && (
              <>
                <Field label="Motivo da perda">
                  <InlineMultiSelect
                    value={negocio.perda_motivos ?? []}
                    options={MOTIVOS_PERDA}
                    labels={MOTIVO_PERDA_LABEL}
                    align="start"
                    ariaLabel="Alterar motivo da perda"
                    onSave={(v) => fieldMut.mutate({ perda_motivos: v })}
                  />
                </Field>
                <Field label="Observação da perda">
                  <InlineText value={negocio.motivo_perda} placeholder="—" onSave={(v) => fieldMut.mutate({ motivo_perda: v || null })} />
                </Field>
              </>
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
                  <Checkbox checked={negocio.inclui_suporte} disabled={fieldMut.isPending} onCheckedChange={(c) => fieldMut.mutate({ inclui_suporte: !!c })} /> Suporte
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={negocio.inclui_treinamento} disabled={fieldMut.isPending} onCheckedChange={(c) => fieldMut.mutate({ inclui_treinamento: !!c })} /> Treinamento
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox checked={negocio.inclui_consultoria} disabled={fieldMut.isPending} onCheckedChange={(c) => fieldMut.mutate({ inclui_consultoria: !!c })} /> Consultoria
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Contatos envolvidos</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-2">
              {contatosVinculados.length === 0 && <div className="text-muted-foreground">Nenhum contato vinculado.</div>}
              {contatosVinculados.map((c) => (
                <ContatoNomeLinkedin key={c.id} id={c.id} nome={c.nome} linkedin={c.linkedin} fonte={c.fonte} />
              ))}
              <div className="border rounded-md p-2 max-h-40 overflow-y-auto space-y-1 mt-2">
                {!negocio.empresa_id && <div className="text-xs text-muted-foreground">Defina a empresa deste negócio para vincular contatos.</div>}
                {negocio.empresa_id && carregandoContatosEmpresa && <div className="text-xs text-muted-foreground">Carregando contatos…</div>}
                {negocio.empresa_id && !carregandoContatosEmpresa && contatosDaEmpresa.length === 0 && <div className="text-xs text-muted-foreground">Nenhum contato cadastrado para esta empresa.</div>}
                {contatosDaEmpresa.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={contatoIds.includes(c.id)} disabled={contatosMut.isPending} onCheckedChange={() => toggleContato(c.id)} />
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

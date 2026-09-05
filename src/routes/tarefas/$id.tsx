import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { PageShell, QueryState } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { InlineText, InlineSelect, InlineTextarea } from "@/components/InlineEdit";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { ArrowLeft, Check, Trash2, CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { TIPO_TAREFA, STATUS_TAREFA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { formatDateBR, mensagemErroAmigavel } from "@/lib/crm/format";
import { invalidarCacheTarefas } from "@/lib/crm/cacheKeys";
import {
  classificarTarefaPorData,
  removerFlagsClienteTarefa,
  somarDias,
  hojeISO,
} from "@/lib/crm/atividades";

export const Route = createFileRoute("/tarefas/$id")({
  component: TarefaDetailPage,
});

type ContatoTarefa = {
  id: string;
  nome: string;
  linkedin: string | null;
  cargo: string | null;
  fonte: string | null;
};
type Tarefa = {
  id: string;
  titulo: string;
  tipo: string | null;
  empresa_id: string | null;
  data_vencimento: string | null;
  prioridade: string;
  status: string;
  observacoes: string | null;
  concluida_em: string | null;
  responsavel_id: string | null;
  created_at: string;
  contatos: ContatoTarefa[];
};
type TarefaRaw = Omit<Tarefa, "contatos"> & {
  tarefa_contatos: { contato: ContatoTarefa | null }[];
};
type Responsavel = { id: string; nome: string };

function TarefaDetailPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [toDelete, setToDelete] = useState(false);

  const {
    data: tarefa,
    isLoading,
    isError,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ["tarefa", id],
    queryFn: async () => {
      // Colunas explícitas (achado do check-up: `select("*")` buscava também
      // `contato_id`, coluna legada que não é mais lida/escrita aqui).
      const { data, error } = await supabase
        .from("tarefas")
        .select(
          "id,titulo,tipo,empresa_id,data_vencimento,prioridade,status,observacoes,concluida_em,responsavel_id,created_at," +
            "tarefa_contatos(contato:contatos(id,nome,linkedin,cargo,fonte))",
        )
        .eq("id", id)
        .single();
      if (error) throw error;
      const { tarefa_contatos, ...t } = data as unknown as TarefaRaw;
      return {
        ...t,
        contatos: tarefa_contatos.map((tc) => tc.contato).filter((c): c is ContatoTarefa => !!c),
      } as Tarefa;
    },
  });
  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );

  // ATÔMICO desde 2026-08-25 (3ª auditoria desta tarefa): status e
  // data_vencimento delegam a crm_transicao_tarefa (migration
  // 20260825240000) — CAS + INSERT em historico_transicoes_tarefa numa
  // única transação. `tarefa` (já carregada acima) fornece o estado
  // PRÉ-edição, nunca um SELECT extra. Campos que não afetam status/
  // data_vencimento (título, tipo, prioridade, empresa, responsável,
  // observações) continuam plain update — nunca foram uma transição.
  const fieldMut = useMutation({
    mutationFn: async (patch: Partial<Tarefa>) => {
      const limpo = removerFlagsClienteTarefa(patch);
      const statusMudou = tarefa && limpo.status !== undefined && limpo.status !== tarefa.status;
      const prazoMudou =
        tarefa &&
        limpo.data_vencimento !== undefined &&
        limpo.data_vencimento !== tarefa.data_vencimento;
      if (tarefa && (statusMudou || prazoMudou)) {
        const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
          p_tarefa_id: id,
          p_patch: limpo as never,
          p_status_anterior: statusMudou ? tarefa.status : undefined,
          p_status_novo: statusMudou ? limpo.status : undefined,
          p_data_vencimento_anterior: (prazoMudou
            ? (tarefa.data_vencimento ?? undefined)
            : undefined) as string | undefined,
          p_data_vencimento_nova: prazoMudou ? (limpo.data_vencimento ?? undefined) : undefined,
          p_empresa_id: tarefa.empresa_id ?? undefined,
          p_responsavel_id: tarefa.responsavel_id ?? undefined,
          p_origem_alteracao: "pagina_tarefa",
        });
        if (error) throw error;
        if (!(data as { ok?: boolean } | null)?.ok) {
          throw new Error(
            "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
          );
        }
        return;
      }
      const { error } = await supabase
        .from("tarefas")
        .update(limpo as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      toast.success("Salvo");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração.")),
  });
  const toggleMut = useMutation({
    mutationFn: async () => {
      if (!tarefa) return;
      const done = tarefa.status !== "Concluída";
      const statusNovo = done ? "Concluída" : "Aberta";
      const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
        p_tarefa_id: id,
        p_patch: { status: statusNovo, concluida_em: done ? new Date().toISOString() : null },
        p_status_anterior: tarefa.status,
        p_status_novo: statusNovo,
        p_empresa_id: tarefa.empresa_id ?? undefined,
        p_responsavel_id: tarefa.responsavel_id ?? undefined,
        p_origem_alteracao: "pagina_tarefa",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      // Faltava feedback aqui (achado da auditoria de 2026-08-13) — `tarefa`
      // ainda reflete o status PRÉ-toggle neste instante (invalidateQueries
      // dispara o refetch em background, não atualiza a variável na hora).
      toast.success(
        tarefa && tarefa.status !== "Concluída" ? "Tarefa concluída" : "Tarefa reaberta",
      );
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar a tarefa.")),
  });
  const reagendarMut = useMutation({
    mutationFn: async () => {
      if (!tarefa) return;
      const novaData = somarDias(hojeISO(), 1);
      const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
        p_tarefa_id: id,
        p_patch: { data_vencimento: novaData },
        p_data_vencimento_anterior: (tarefa.data_vencimento ?? undefined) as string | undefined,
        p_data_vencimento_nova: novaData,
        p_empresa_id: tarefa.empresa_id ?? undefined,
        p_responsavel_id: tarefa.responsavel_id ?? undefined,
        p_origem_alteracao: "pagina_tarefa",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      toast.success("Tarefa reagendada");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível reagendar a tarefa.")),
  });
  const delMut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("tarefas").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheTarefas(qc);
      toast.success("Tarefa removida");
      navigate({ to: "/tarefas" });
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a tarefa.")),
  });

  if (isLoading || isError || !tarefa) {
    return (
      <PageShell>
        <Button variant="ghost" size="icon" aria-label="Voltar" asChild className="mb-3">
          <Link to="/tarefas">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <QueryState
          isLoading={isLoading}
          isError={isError}
          isEmpty={!tarefa}
          emptyLabel="Tarefa não encontrada."
          onRetry={() => refetch()}
          isRetrying={isRefetching}
        />
      </PageShell>
    );
  }

  const flags = classificarTarefaPorData(tarefa);
  const vencida = flags.vencida;

  return (
    <PageShell>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <Button variant="ghost" size="icon" aria-label="Voltar" asChild>
          <Link to="/tarefas">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <h1
          className={`text-xl font-semibold ${tarefa.status === "Concluída" ? "line-through text-muted-foreground" : ""}`}
        >
          <InlineText
            value={tarefa.titulo}
            onSave={(v) => {
              const t = v.trim();
              if (!t) {
                toast.error("Título não pode ficar vazio");
                return;
              }
              fieldMut.mutate({ titulo: t });
            }}
          />
        </h1>
        <StatusBadge value={tarefa.status} />
        <div className="flex gap-1 ml-auto">
          <Button
            size="sm"
            variant="outline"
            disabled={toggleMut.isPending}
            onClick={() => toggleMut.mutate()}
          >
            <Check className="h-4 w-4 mr-1" />
            {tarefa.status === "Concluída" ? "Reabrir" : "Concluir"}
          </Button>
          {vencida && (
            <Button
              size="sm"
              variant="outline"
              disabled={reagendarMut.isPending}
              onClick={() => reagendarMut.mutate()}
            >
              <CalendarClock className="h-4 w-4 mr-1" />
              Reagendar +1 dia
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setToDelete(true)}>
            <Trash2 className="h-4 w-4 mr-1 text-destructive" />
            Excluir
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dados da tarefa</CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <Field label="Tipo">
              <InlineSelect
                value={tarefa.tipo ?? ""}
                placeholder="Selecionar"
                options={TIPO_TAREFA.map((s) => ({ value: s, label: s }))}
                ariaLabel="Alterar tipo"
                onSave={(v) => fieldMut.mutate({ tipo: v })}
              />
            </Field>
            <Field label="Status">
              <InlineSelect
                value={tarefa.status}
                options={STATUS_TAREFA.map((s) => ({ value: s, label: s }))}
                ariaLabel="Alterar status"
                onSave={(v) =>
                  fieldMut.mutate({
                    status: v,
                    concluida_em: v === "Concluída" ? new Date().toISOString() : null,
                  })
                }
              />
            </Field>
            <Field label="Prioridade">
              <InlineSelect
                value={tarefa.prioridade}
                options={PRIORIDADE_EMPRESA.map((s) => ({ value: s, label: s }))}
                ariaLabel="Alterar prioridade"
                onSave={(v) => fieldMut.mutate({ prioridade: v })}
              />
            </Field>
            <Field label="Vencimento">
              <InlineText
                type="date"
                value={tarefa.data_vencimento}
                valueClassName={vencida ? "text-destructive font-medium" : ""}
                onSave={(v) => fieldMut.mutate({ data_vencimento: v || null })}
              />
            </Field>
            <Field label="Empresa relacionada">
              <InlineSelect
                value={tarefa.empresa_id ?? ""}
                placeholder="Selecionar"
                options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                ariaLabel="Alterar empresa relacionada"
                onSave={(v) => fieldMut.mutate({ empresa_id: v || null })}
              />
            </Field>
            <Field label="Responsável">
              <InlineSelect
                value={tarefa.responsavel_id ?? "none"}
                options={[
                  { value: "none", label: "Sem responsável" },
                  ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                ]}
                ariaLabel="Alterar responsável"
                onSave={(v) => fieldMut.mutate({ responsavel_id: v === "none" ? null : v })}
              />
            </Field>
            <Field label="Criada em">
              <span>{formatDateBR(tarefa.created_at)}</span>
            </Field>
            {tarefa.concluida_em && (
              <Field label="Concluída em">
                <span>{formatDateBR(tarefa.concluida_em)}</span>
              </Field>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contato(s) relacionado(s)</CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-2">
              {tarefa.contatos.length === 0 && (
                <div className="text-muted-foreground">Nenhum contato vinculado.</div>
              )}
              {tarefa.contatos.map((c) => (
                <ContatoNomeLinkedin
                  key={c.id}
                  id={c.id}
                  nome={c.nome}
                  linkedin={c.linkedin}
                  fonte={c.fonte}
                />
              ))}
              {tarefa.empresa_id && empresaMap[tarefa.empresa_id] && (
                <div className="text-xs text-muted-foreground pt-1">
                  Empresa:{" "}
                  <Link
                    to="/empresas/$id"
                    params={{ id: tarefa.empresa_id }}
                    className="hover:underline hover:text-accent"
                  >
                    {empresaMap[tarefa.empresa_id]}
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Observações</CardTitle>
            </CardHeader>
            <CardContent>
              <InlineTextarea
                value={tarefa.observacoes}
                onSave={(v) => fieldMut.mutate({ observacoes: v || null })}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={toDelete} onOpenChange={setToDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover tarefa?</AlertDialogTitle>
            <AlertDialogDescription>{`"${tarefa.titulo}" será removida permanentemente.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={delMut.isPending} onClick={() => delMut.mutate()}>
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1 border-b border-border/50 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

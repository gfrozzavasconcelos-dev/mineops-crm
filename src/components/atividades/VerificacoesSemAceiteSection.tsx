import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { ExternalLink, CheckCircle2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { formatDateBR, getLinkedinHref, mensagemErroAmigavel } from "@/lib/crm/format";
import { atualizarContatoComTransicaoStatus } from "@/lib/crm/historico";
import {
  reiniciarVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  getMaxVerificacoesAceite,
  STATUS_ELEGIVEIS_VERIFICACAO_ACEITE,
} from "@/lib/crm/verificacoesAceite";
import { comSelectVerificacoesAceite, VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";

/**
 * Categoria dedicada "Verificações sem aceite" — NUNCA
 * entra na lista/contagem/badge normal de Atividades atrasadas nem no
 * Dashboard (consulta própria, isolada da consulta geral de atividades).
 *
 * Protegida por VERIFICACOES_ACEITE_DISPONIVEL (schemaFlags.ts) — `true`
 * desde a aplicação da migration 20260715130000_verificacoes_aceite_convite.sql
 * (2026-07-15). Quem renderiza este componente (atividades-atrasadas.tsx)
 * já só o faz quando a flag é `true`; o guard abaixo é defesa em profundidade
 * (nunca consulta a coluna inexistente se este componente for montado antes
 * de a flag existir, ex.: rollback).
 */
export function VerificacoesSemAceiteSection() {
  const qc = useQueryClient();

  const {
    data: contatos = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["atividades", "verificacoes-sem-aceite"],
    enabled: VERIFICACOES_ACEITE_DISPONIVEL,
    queryFn: async () => {
      const select = comSelectVerificacoesAceite(
        "id,nome,cargo,status,linkedin,empresa_id,responsavel_id,empresas(nome),responsaveis(nome)",
      );
      // O teto (MAX) depende da família do status desde 2026-08-11 (convite=3,
      // agendamento=2) — nunca mais um `.gte` fixo. Busca só o universo elegível
      // (`verificacoes_convite > 0` já descarta quem nunca teve verificação
      // registrada, população pequena) e decide o corte real em memória com a
      // MESMA função pura usada pelo resto do CRM (estaNaCategoriaEspecialVerificacao).
      const { data, error } = await supabase
        .from("contatos")
        .select(select)
        .in("status", STATUS_ELEGIVEIS_VERIFICACAO_ACEITE)
        .gt("verificacoes_convite", 0)
        .order("nome");
      if (error) throw error;
      const todos = data as unknown as ContatoVerificacaoEspecial[];
      return todos.filter((c) =>
        estaNaCategoriaEspecialVerificacao(c.verificacoes_convite, c.status),
      );
    },
  });

  function invalidarTudo() {
    // As duas mutations desta seção gravam em `contatos` — e `conviteAceitoMut`
    // troca o STATUS (para "Conectado") e grava `historico_transicoes_status`.
    // Até 2026-09-04 aqui só se invalidava 2 chaves à mão, com a justificativa
    // de "não invalidar o prefixo dashboard/atividades à toa"; a justificativa
    // era boa mas a lista era curta demais: funil, Indicadores Comerciais,
    // /estagio-funil, /leads e os cards de histórico do Dashboard mudam DE FATO
    // quando um convite é aceito. O conjunto único resolve as duas coisas —
    // cobre todos os leitores reais de `contatos` e continua sem usar prefixo
    // genérico.
    invalidarCacheContatos(qc);
  }

  const conviteAceitoMut = useMutation({
    mutationFn: async (c: ContatoVerificacaoEspecial) => {
      // atualizarContatoComTransicaoStatus (fonte única de concorrência de
      // status, historico.ts) — achado da auditoria de 2026-08-13: esta
      // mutation fazia UPDATE direto + registrarTransicaoStatus separado, SEM
      // compare-and-swap, diferente de todo outro ponto do CRM que troca
      // status. Mesmo efeito líquido (patch + histórico), agora protegido
      // contra edição concorrente (clique duplo, ou o contato já ter mudado
      // de status por outra ação enquanto esta tela estava aberta).
      await atualizarContatoComTransicaoStatus(supabase, {
        id: c.id,
        patch: { verificacoes_convite: reiniciarVerificacaoAceite(), status: "Conectado" },
        transicao: {
          statusAnterior: c.status,
          statusNovo: "Conectado",
          empresaId: c.empresa_id,
          origemAlteracao: "verificacoes_sem_aceite",
        },
      });
    },
    onSuccess: () => {
      invalidarTudo();
      toast.success("Convite aceito — contato voltou ao acompanhamento normal");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível registrar o aceite do convite.")),
  });

  const reativarMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("contatos")
        .update({ verificacoes_convite: reiniciarVerificacaoAceite() } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarTudo();
      toast.success("Acompanhamento reativado — contagem de verificações reiniciada");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível reativar o acompanhamento.")),
  });

  if (!VERIFICACOES_ACEITE_DISPONIVEL) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between">
          <span>Verificações sem aceite</span>
          <span className="text-xs text-muted-foreground font-normal">{contatos.length}</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading && <div className="text-xs text-muted-foreground py-4">Carregando…</div>}
        {isError && (
          <div className="text-xs text-destructive py-4">
            Erro ao carregar — verifique sua conexão e tente novamente.
          </div>
        )}
        {!isLoading && !isError && contatos.length === 0 && (
          <div className="text-xs text-muted-foreground py-4">
            Nenhum contato nesta categoria no momento.
          </div>
        )}
        {contatos.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contato</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Cargo</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead>Verificações</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contatos.map((c) => {
                const href = getLinkedinHref(c.linkedin);
                const pendente = conviteAceitoMut.isPending || reativarMut.isPending;
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link
                        to="/contatos/$id"
                        params={{ id: c.id }}
                        className="font-medium hover:underline hover:text-accent"
                      >
                        {c.nome}
                      </Link>
                      {href && (
                        <div>
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-accent hover:underline"
                          >
                            LinkedIn
                          </a>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {c.empresas?.nome ?? "—"}
                    </TableCell>
                    <TableCell
                      className="text-sm text-muted-foreground max-w-60 truncate"
                      title={c.cargo || undefined}
                    >
                      {c.cargo || "—"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {c.responsaveis?.nome ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {/* Data visível no texto, não só no title (achado da auditoria de
                          acessibilidade) — antes era a única fonte da data da última verificação,
                          inacessível por teclado/toque/leitor de tela. */}
                      {c.verificacoes_convite}/{getMaxVerificacoesAceite(c.status)}
                      {c.verificacao_convite_em && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {formatDateBR(c.verificacao_convite_em)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pendente}
                          onClick={() => conviteAceitoMut.mutate(c)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Convite aceito
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pendente}
                          onClick={() => reativarMut.mutate(c.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1" /> Reativar acompanhamento
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          asChild
                          title="Abrir contato"
                          aria-label="Abrir contato"
                        >
                          <Link to="/contatos/$id" params={{ id: c.id }}>
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

type ContatoVerificacaoEspecial = {
  id: string;
  nome: string;
  cargo: string;
  status: string;
  linkedin: string | null;
  empresa_id: string | null;
  responsavel_id: string | null;
  empresas: { nome: string } | null;
  responsaveis: { nome: string } | null;
  verificacoes_convite: number;
  verificacao_convite_em: string | null;
};

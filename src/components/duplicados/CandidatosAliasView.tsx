// ---------------------------------------------------------------------------
// CANDIDATOS A ALIAS DE EMPRESA — somente leitura, nada é confirmado.
//
// `ALIASES_EMPRESA_CONFIRMADOS` está vazio. Esta tela levanta CANDIDATOS a
// partir das empresas cadastradas, com evidência, para que uma pessoa decida —
// e deixa explícito, o tempo todo, que candidato NÃO é alias:
//
//   candidato = suspeita calculada, sem valor de verdade
//   alias     = afirmação humana, com autor e data
//
// Confirmar depende da proposta C (persistência), não autorizada. Enquanto
// isso, a tela mostra o efeito que a confirmação TERIA — nunca um efeito
// aplicado.
// ---------------------------------------------------------------------------
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { QueryState } from "@/components/PageShell";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { Tags, ShieldAlert } from "lucide-react";
import { ALIASES_EMPRESA_CONFIRMADOS } from "@/lib/crm/identidadeEmpresa";
import { useEmpresasParaRevisao } from "@/hooks/useEmpresasParaRevisao";
import {
  levantarCandidatosAlias,
  simularAliasConfirmado,
  resumirCandidatos,
  LABEL_ORIGEM_CANDIDATO,
  LABEL_RECOMENDACAO,
  type EmpresaCadastrada,
  type RecomendacaoAlias,
} from "@/lib/crm/candidatosAlias";

const POR_PAGINA = 12;

const TOM: Record<RecomendacaoAlias, string> = {
  confirmar: "bg-success/15 text-success border-success/30",
  revisar: "bg-warning/15 text-warning-foreground border-warning/40",
  rejeitar: "bg-destructive/15 text-destructive border-destructive/30",
};

export function CandidatosAliasView() {
  const [pagina, setPagina] = useState(1);
  const [filtro, setFiltro] = useState<RecomendacaoAlias | "todos">("todos");

  // MESMA consulta da aba de duplicidade de empresas — ver
  // useEmpresasParaRevisao. Este módulo usa só id/nome/normalizado/website/
  // linkedin; receber as colunas extras não custa nada além dos bytes que a
  // outra aba já baixaria, e evita uma segunda ida à rede ao trocar de aba.
  const {
    data: empresas = [],
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useEmpresasParaRevisao();

  const candidatos = useMemo(() => levantarCandidatosAlias(empresas), [empresas]);
  const filtrados = useMemo(
    () => (filtro === "todos" ? candidatos : candidatos.filter((c) => c.recomendacao === filtro)),
    [candidatos, filtro],
  );
  const resumo = useMemo(() => resumirCandidatos(candidatos), [candidatos]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const daPagina = filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const confirmados = Object.keys(ALIASES_EMPRESA_CONFIRMADOS).length;

  return (
    <>
      {/* O aviso vem primeiro: quem chega aqui precisa saber que nada nesta
          tela vira alias — do contrário trataria a recomendação como decisão. */}
      <div className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm flex gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-warning-foreground" />
        <div>
          <strong>Nada aqui é confirmado.</strong> Estes são <em>candidatos</em> calculados a partir
          das empresas já cadastradas. Um alias só existe quando uma pessoa afirma que dois nomes
          são a mesma empresa — com autor e data. Hoje há <strong>{confirmados}</strong> alias
          confirmado(s) no sistema, e confirmar depende da proposta C, ainda não autorizada.
        </div>
      </div>

      <QueryState
        isLoading={isLoading}
        isError={isError}
        isEmpty={false}
        loadingLabel="Procurando candidatos entre as empresas cadastradas…"
        errorLabel="Não foi possível carregar as empresas. A lista abaixo não reflete a base."
        onRetry={() => refetch()}
        isRetrying={isRefetching}
      />

      {!isLoading && !isError && (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {(["todos", "confirmar", "revisar", "rejeitar"] as const).map((r) => (
              <Button
                key={r}
                size="sm"
                variant={filtro === r ? "default" : "outline"}
                className="h-7 text-xs"
                onClick={() => {
                  setFiltro(r);
                  setPagina(1);
                }}
              >
                {r === "todos"
                  ? `Todos (${resumo.total})`
                  : `${LABEL_RECOMENDACAO[r].split(" —")[0]} (${resumo.porRecomendacao[r] ?? 0})`}
              </Button>
            ))}
          </div>

          {filtrados.length === 0 ? (
            <EmptyState
              icon={Tags}
              title="Nenhum candidato a alias"
              description="Nenhuma empresa cadastrada sugere um apelido para outra. Nome idêntico não conta — isso é duplicidade, e aparece na aba Empresas."
            />
          ) : (
            <div className="space-y-2">
              {daPagina.map((c) => {
                const simulado = simularAliasConfirmado(c);
                return (
                  <Card key={`${c.aliasChave}-${c.empresaId}`}>
                    <CardContent className="p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="text-sm">
                          <span className="font-medium">{c.nomeRecebido}</span>
                          <span className="text-muted-foreground"> → </span>
                          <Link
                            to="/empresas/$id"
                            params={{ id: c.empresaId }}
                            className="font-medium hover:underline hover:text-accent"
                          >
                            {c.empresaNome}
                          </Link>
                        </div>
                        <span className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[10px]">
                            {LABEL_ORIGEM_CANDIDATO[c.origem]}
                          </Badge>
                          <Badge variant="outline" className={`${TOM[c.recomendacao]} text-[10px]`}>
                            {LABEL_RECOMENDACAO[c.recomendacao]}
                          </Badge>
                        </span>
                      </div>

                      <div className="text-xs text-muted-foreground">
                        confiança {Math.round(c.confianca * 100)}% ·{" "}
                        {c.evidencias.join(" · ") || "sem evidência"}
                        {c.conflitos.length > 0 && (
                          <span className="text-destructive">
                            {" "}
                            · conflitos: {c.conflitos.join(", ")}
                          </span>
                        )}
                      </div>

                      <div className="text-xs border rounded p-2 bg-muted/40">
                        <span className="text-muted-foreground">Se confirmado: </span>
                        {simulado.efeito}
                      </div>

                      {/* Botão desabilitado com o motivo ao lado: esconder a ação
                          faria a tela parecer incompleta; habilitá-la gravaria um
                          alias sem autor, que é o oposto do que alias significa. */}
                      <div className="flex items-center gap-2 pt-1">
                        <Button size="sm" disabled title="Confirmação não autorizada nesta versão">
                          Confirmar alias
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          Desabilitado: confirmar exige persistir autor e data (proposta C).
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              <ListPagination
                page={pagina}
                totalPages={totalPaginas}
                totalItems={filtrados.length}
                pageSize={POR_PAGINA}
                onPageChange={setPagina}
              />
            </div>
          )}

          <p className="text-xs text-muted-foreground mt-3">
            Limitação declarada: não existe histórico das escolhas feitas no preview da importação —
            nenhuma tabela registra "o operador vinculou este nome a esta empresa". Por isso nenhum
            candidato aqui tem origem em decisão manual: seria inventar evidência humana onde houve
            só cálculo.
          </p>
        </>
      )}
    </>
  );
}

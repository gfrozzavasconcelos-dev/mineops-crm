// ---------------------------------------------------------------------------
// Revisão de EMPRESAS duplicadas — REVISÃO E SIMULAÇÃO, nunca mesclagem.
//
// Régua separada da de contatos de propósito (ver duplicadosEmpresas.ts):
// empresa colide de formas que pessoa não colide — sigla vs. extenso, razão
// social vs. fantasia, matriz vs. filial, empresas distintas do mesmo grupo.
//
// Nada aqui exclui, arquiva, transfere vínculo ou grava decisão. A mesclagem
// depende da proposta E (RPC transacional) e a persistência do "não são
// duplicadas" depende da proposta D — nenhuma das duas aplicada.
//
// Redesenho de 2026-08-22 (pedido explícito — "ta ruim e pouco intuitivo",
// "sem exagero de dados"): mesmo padrão de DuplicadosContatosView — campos
// iguais colapsam numa linha de resumo, vínculos saem de 3 linhas para 1, e
// os nomes comparados aparecem mesmo com o card recolhido.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { QueryState } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { Building2, EyeOff, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react";
import { formatDateBR } from "@/lib/crm/format";
import { useEmpresasParaRevisao } from "@/hooks/useEmpresasParaRevisao";
import {
  detectarDuplicadosEmpresas,
  sugerirEmpresaPrincipal,
  simularMesclagemEmpresas,
  dominioDeWebsite,
  LABEL_CLASSIFICACAO_EMPRESA,
  NIVEL_POR_CLASSIFICACAO_EMPRESA,
  type EmpresaDuplicavel,
  type ClassificacaoDuplicadoEmpresa,
  type VinculosEmpresa,
  type NivelConfiancaDuplicadoEmpresa,
  type GrupoDuplicadoEmpresa,
} from "@/lib/crm/duplicadosEmpresas";

const POR_PAGINA = 10;

/** Cor por classificação — sempre acompanhada do texto, nunca só cor. */
const TOM: Record<ClassificacaoDuplicadoEmpresa, string> = {
  confirmado: "bg-destructive/15 text-destructive border-destructive/30",
  provavel: "bg-warning/15 text-warning-foreground border-warning/40",
  ambiguo: "bg-warning/15 text-warning-foreground border-warning/40",
  possivel: "bg-secondary text-secondary-foreground",
  nao_duplicado: "bg-secondary text-secondary-foreground",
};
/** Mesmo tom do badge, aplicado como faixa esquerda do card — permite escanear a fila por confiança sem ler texto. */
const FAIXA: Record<ClassificacaoDuplicadoEmpresa, string> = {
  confirmado: "border-l-destructive",
  provavel: "border-l-warning",
  ambiguo: "border-l-warning",
  possivel: "border-l-border",
  nao_duplicado: "border-l-border",
};

/**
 * `nivelFiltro` (opcional) — deep-link dos cards "Empresas duplicadas"/
 * "Possíveis empresas duplicadas" do BI (Indicadores Comerciais → Qualidade
 * dos dados): quando presente, só mostra os grupos daquele nível de
 * confiança (confirmado, ou provável+ambíguo+possível juntos).
 */
export function DuplicadosEmpresasView({
  nivelFiltro,
}: {
  nivelFiltro?: NivelConfiancaDuplicadoEmpresa;
}) {
  const [descartados, setDescartados] = useState<Set<string>>(new Set());
  const [expandido, setExpandido] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  useEffect(() => setPagina(1), [nivelFiltro]);

  // Base inteira: a duplicata pode estar em qualquer página, então paginar no
  // servidor esconderia grupos. A paginação acontece sobre os GRUPOS formados.
  // Consulta no hook compartilhado (useEmpresasParaRevisao) — outras telas
  // (Indicadores Comerciais) também a consomem, nunca uma busca própria aqui.
  const {
    data: empresas = [],
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useEmpresasParaRevisao();

  const grupos = useMemo(() => detectarDuplicadosEmpresas(empresas), [empresas]);
  const visiveis = useMemo(() => {
    const semDescartados = grupos.filter((g) => !descartados.has(g.chave));
    return nivelFiltro
      ? semDescartados.filter(
          (g) => NIVEL_POR_CLASSIFICACAO_EMPRESA[g.classificacao] === nivelFiltro,
        )
      : semDescartados;
  }, [grupos, descartados, nivelFiltro]);

  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  // Descartar grupos da última página reduz `totalPaginas` sem nunca reduzir
  // `pagina` sozinho — sem isso, a tela ficava em branco (página > total,
  // `daPagina` vazio) sem indicar o motivo (achado desta auditoria, mesmo
  // bug de DuplicadosContatosView).
  useEffect(() => setPagina((p) => Math.min(p, totalPaginas)), [totalPaginas]);
  const daPagina = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  // Vínculos SÓ das empresas dos grupos exibidos — 3 consultas agregadas,
  // nunca uma por linha. Buscado para a PÁGINA inteira porque o resumo
  // aparece já no cabeçalho recolhido de cada card.
  const idsVisiveis = useMemo(
    () => daPagina.flatMap((g) => g.empresas.map((e) => e.id)).sort(),
    [daPagina],
  );

  const { data: vinculos = {} } = useQuery<VinculosEmpresa>({
    queryKey: ["duplicados-empresas", "vinculos", idsVisiveis],
    enabled: idsVisiveis.length > 0,
    queryFn: async () => {
      const [contatos, oportunidades, negocios] = await Promise.all([
        supabase.from("contatos").select("empresa_id").in("empresa_id", idsVisiveis),
        supabase.from("oportunidades").select("empresa_id").in("empresa_id", idsVisiveis),
        supabase.from("negocios").select("empresa_id").in("empresa_id", idsVisiveis),
      ]);
      const mapa: VinculosEmpresa = {};
      const somar = (
        linhas: { empresa_id: string | null }[] | null,
        campo: "contatos" | "oportunidades" | "negocios",
      ) => {
        for (const l of linhas ?? []) {
          if (!l.empresa_id) continue;
          mapa[l.empresa_id] ??= { contatos: 0, oportunidades: 0, negocios: 0 };
          mapa[l.empresa_id][campo] += 1;
        }
      };
      somar(contatos.data, "contatos");
      somar(oportunidades.data, "oportunidades");
      somar(negocios.data, "negocios");
      return mapa;
    },
  });

  // Campos de comparação — fonte única para dividir "o que diverge" (mostrado
  // sempre) de "o que é igual" (resumido numa linha só).
  const campos = useMemo(
    () => [
      { rotulo: "Domínio", valor: (e: EmpresaDuplicavel) => dominioDeWebsite(e.website) },
      { rotulo: "Website", valor: (e: EmpresaDuplicavel) => e.website },
      { rotulo: "LinkedIn", valor: (e: EmpresaDuplicavel) => e.linkedin },
      { rotulo: "Segmento", valor: (e: EmpresaDuplicavel) => e.segmento },
      { rotulo: "País", valor: (e: EmpresaDuplicavel) => e.pais },
      { rotulo: "Estado", valor: (e: EmpresaDuplicavel) => e.estado },
      { rotulo: "Status", valor: (e: EmpresaDuplicavel) => e.status },
      { rotulo: "Criada em", valor: (e: EmpresaDuplicavel) => formatDateBR(e.created_at ?? null) },
    ],
    [],
  );

  return (
    <>
      {/* Carregando, erro e vazio são estados SEPARADOS: falha de leitura não
          pode aparecer como "nenhuma duplicidade", que soaria como boa notícia. */}
      <QueryState
        isLoading={isLoading}
        isError={isError}
        isEmpty={false}
        loadingLabel="Analisando as empresas cadastradas…"
        errorLabel="Não foi possível carregar as empresas. A lista abaixo não reflete a base."
        onRetry={() => refetch()}
        isRetrying={isRefetching}
      />

      {!isLoading && !isError && (
        <>
          {visiveis.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Nenhuma empresa suspeita"
              description={
                nivelFiltro
                  ? "Nenhum grupo nesse nível de confiança agora — pode ter sido descartado nesta sessão ou a base mudou desde que você clicou no card."
                  : "Nenhum cadastro foi agrupado como possível duplicidade. Nome parecido sozinho não confirma — é preciso domínio, LinkedIn ou nome equivalente após normalizar."
              }
            />
          ) : (
            <div className="space-y-2">
              {daPagina.map((g) => {
                const principal = sugerirEmpresaPrincipal(g, vinculos);
                const impacto = simularMesclagemEmpresas(g, principal.id, vinculos);
                const aberto = expandido === g.chave;
                const { divergentes, iguais } = compararCampos(g, campos);
                return (
                  <Card key={g.chave} className={`border-l-4 ${FAIXA[g.classificacao]}`}>
                    {/* Densidade + hierarquia de ações — mesmo tratamento de
                        DuplicadosContatosView.tsx (refatoração de design
                        system, 2026-09-04). */}
                    <CardHeader className="gap-1 p-3 pb-2">
                      <CardTitle className="text-sm flex items-center justify-between flex-wrap gap-2">
                        <span className="inline-flex items-center gap-2 flex-wrap">
                          <Badge
                            variant="outline"
                            className={`${TOM[g.classificacao]} text-[10px]`}
                          >
                            {LABEL_CLASSIFICACAO_EMPRESA[g.classificacao]}
                          </Badge>
                          <span className="text-xs text-muted-foreground font-normal">
                            {Math.round(g.confianca * 100)}% confiança
                          </span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => setExpandido(aberto ? null : g.chave)}
                            aria-expanded={aberto}
                          >
                            {aberto ? (
                              <>
                                Ocultar <ChevronUp className="h-3.5 w-3.5 ml-1" />
                              </>
                            ) : (
                              <>
                                Comparar <ChevronDown className="h-3.5 w-3.5 ml-1" />
                              </>
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground"
                            title="Some da lista até recarregar a página — a decisão NÃO é salva (depende da proposta D)"
                            onClick={() => setDescartados((s) => new Set(s).add(g.chave))}
                          >
                            <EyeOff className="h-3.5 w-3.5 mr-1" />
                            Não são duplicadas
                          </Button>
                        </span>
                      </CardTitle>
                      {/* Nomes visíveis mesmo recolhido — antes só apareciam clicando em
                          "Comparar", obrigando a abrir todo card só para saber QUAIS
                          cadastros estão sendo comparados. */}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                        {g.empresas.map((e, i) => (
                          <span key={e.id} className="inline-flex items-center gap-1">
                            {i > 0 && <span className="text-muted-foreground">↔</span>}
                            <Link
                              to="/empresas/$id"
                              params={{ id: e.id }}
                              className="hover:underline hover:text-accent"
                            >
                              {e.nome}
                            </Link>
                            {e.id === principal.id && g.empresas.length > 1 && (
                              <Badge
                                variant="outline"
                                className="text-[9px] bg-success/15 text-success border-success/30"
                              >
                                principal sugerido
                              </Badge>
                            )}
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                        <span>{g.evidencias.join(" · ") || "sem evidência forte"}</span>
                        {g.conflitos.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 font-medium text-warning-foreground">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {g.conflitos.join(", ")}
                          </span>
                        )}
                      </div>
                    </CardHeader>

                    {aberto && (
                      <CardContent className="pt-0 space-y-3">
                        {iguais.length > 0 && (
                          <p className="text-xs text-muted-foreground">
                            Campos iguais nos {g.empresas.length} cadastros:{" "}
                            {iguais.map((l) => `${l.rotulo} (${l.valorComum})`).join(", ")}.
                          </p>
                        )}
                        <div className="overflow-x-auto">
                          <Table>
                            <TableBody>
                              {divergentes.length === 0 ? (
                                <TableRow>
                                  <TableCell className="text-xs text-muted-foreground p-2">
                                    Nenhum campo diverge entre os cadastros — só o nome os separa.
                                  </TableCell>
                                </TableRow>
                              ) : (
                                divergentes.map((l) => (
                                  <TableRow key={l.rotulo}>
                                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                      {l.rotulo}
                                    </TableCell>
                                    {l.valores.map((v, i) => (
                                      <TableCell
                                        key={g.empresas[i].id}
                                        className="text-xs text-destructive font-medium"
                                      >
                                        {v || "—"}
                                      </TableCell>
                                    ))}
                                  </TableRow>
                                ))
                              )}
                              <TableRow>
                                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                  Vínculos
                                </TableCell>
                                {g.empresas.map((e) => {
                                  const v = vinculos[e.id];
                                  return (
                                    <TableCell key={e.id} className="text-xs text-muted-foreground">
                                      {v?.contatos ?? 0} contatos · {v?.oportunidades ?? 0}{" "}
                                      oportunidades · {v?.negocios ?? 0} negócios
                                    </TableCell>
                                  );
                                })}
                              </TableRow>
                            </TableBody>
                          </Table>
                        </div>

                        {g.empresas.length > 1 && (
                          <div className="text-xs border rounded p-2 bg-muted/40 space-y-1">
                            <div className="font-medium">
                              Se mesclados em {principal.nome}: {impacto.contatosMovidos}{" "}
                              contato(s), {impacto.oportunidadesMovidas} oportunidade(s) e{" "}
                              {impacto.negociosMovidos} negócio(s) passariam para o cadastro
                              principal; {impacto.duplicadasIds.length} cadastro(s) seriam
                              arquivados.
                            </div>
                            {impacto.camposEmConflito.length > 0 && (
                              <div className="text-destructive">
                                Campos divergentes que exigiriam decisão:{" "}
                                {impacto.camposEmConflito.map((c) => c.campo).join(", ")}.
                              </div>
                            )}
                            <div className="text-muted-foreground">
                              Simulação — mesclagem de empresas depende de uma RPC transacional
                              ainda não criada (proposta E).
                            </div>
                          </div>
                        )}
                      </CardContent>
                    )}
                  </Card>
                );
              })}

              <ListPagination
                page={pagina}
                totalPages={totalPaginas}
                totalItems={visiveis.length}
                pageSize={POR_PAGINA}
                onPageChange={setPagina}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}

/**
 * Separa os campos de comparação em "divergentes" (aparecem sempre) e
 * "iguais" (resumidos numa frase só) — nunca despejar as duas coisas juntas
 * na mesma tabela (achado de 2026-08-22: "sem exagero de dados").
 */
function compararCampos(
  grupo: GrupoDuplicadoEmpresa,
  campos: { rotulo: string; valor: (e: EmpresaDuplicavel) => string | null | undefined }[],
) {
  const linhas = campos.map((campo) => {
    const valores = grupo.empresas.map((e) => (campo.valor(e) ?? "").trim());
    const preenchidos = valores.filter(Boolean);
    const divergem = new Set(preenchidos).size > 1;
    return { rotulo: campo.rotulo, valores, divergem, valorComum: preenchidos[0] ?? "" };
  });
  return {
    divergentes: linhas.filter((l) => l.divergem),
    iguais: linhas.filter((l) => !l.divergem && l.valorComum),
  };
}

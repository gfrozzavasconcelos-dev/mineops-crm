// ---------------------------------------------------------------------------
// Revisão de CONTATOS duplicados — extraído de src/routes/duplicados.tsx quando
// a rota passou a ter abas (contatos, empresas).
//
// Nenhuma lógica de detecção mudou aqui: contato e empresa têm réguas de
// deduplicação DIFERENTES e deliberadamente separadas (ver duplicados.ts e
// duplicadosEmpresas.ts), então as duas revisões também ficam separadas.
//
// Redesenho de 2026-08-22 (pedido explícito — "ta ruim e pouco intuitivo",
// "sem exagero de dados"): a comparação expandida mostrava 13 linhas fixas
// mesmo quando a maioria dos campos era IDÊNTICA entre os registros — o que
// importa para decidir é o que DIVERGE. Campos iguais colapsam numa única
// linha de resumo; vínculos (interações/tarefas/negócios) saem de 3 linhas
// para 1. O cabeçalho do grupo agora mostra os nomes comparados mesmo
// recolhido — antes só aparecia clicando em "Comparar".
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { QueryState } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { OrigemLeadBadge } from "@/components/comercial/OrigemLeadBadge";
import { CopyCheck, EyeOff, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { formatDateBR, getLinkedinHref } from "@/lib/crm/format";
import {
  detectarDuplicados,
  sugerirPrincipal,
  simularMesclagem,
  LABEL_CLASSIFICACAO_DUPLICADO,
  NIVEL_POR_CLASSIFICACAO_DUPLICADO,
  type ContatoDuplicavel,
  type ClassificacaoDuplicado,
  type NivelConfiancaDuplicado,
  type GrupoDuplicado,
} from "@/lib/crm/duplicados";

const POR_PAGINA = 10;

/** Cor por classificação — sempre acompanhada do texto, nunca só cor. */
const TOM: Record<ClassificacaoDuplicado, string> = {
  confirmado: "bg-destructive/15 text-destructive border-destructive/30",
  provavel: "bg-warning/15 text-warning-foreground border-warning/40",
  possivel: "bg-secondary text-secondary-foreground",
  homonimo: "bg-secondary text-secondary-foreground",
  nao_duplicado: "bg-secondary text-secondary-foreground",
};
/** Mesmo tom do badge, aplicado como faixa esquerda do card — permite escanear a fila por confiança sem ler texto. */
const FAIXA: Record<ClassificacaoDuplicado, string> = {
  confirmado: "border-l-destructive",
  provavel: "border-l-warning",
  possivel: "border-l-border",
  homonimo: "border-l-border",
  nao_duplicado: "border-l-border",
};

type ContatoBruto = ContatoDuplicavel & { empresa_id: string | null; fonte?: string | null };
type Vinculos = Record<
  string,
  { interacoes: number; tarefas: number; oportunidades: number; negocios: number }
>;

/**
 * Revisão de contatos duplicados — REVISÃO E SIMULAÇÃO, nunca mesclagem.
 *
 * A detecção vive em src/lib/crm/duplicados.ts (domínio puro); esta tela só
 * exibe. Nada aqui exclui, arquiva, transfere vínculo ou grava decisão: a
 * mesclagem real depende da proposta E (RPC transacional) e a persistência do
 * "não são duplicados" depende da proposta D — nenhuma das duas aplicada.
 *
 * Descartar um grupo é estado LOCAL da sessão: sai da lista até recarregar a
 * página. Fingir que a decisão foi salva seria pior que não oferecer o botão.
 *
 * `nivelFiltro` (opcional) — deep-link dos cards "Contatos duplicados"/
 * "Possíveis contatos duplicados" do BI (Indicadores Comerciais → Qualidade
 * dos dados): quando presente, só mostra os grupos daquele nível de
 * confiança (confirmado, ou provável+possível juntos), em vez de despejar
 * todos.
 */
export function DuplicadosContatosView({ nivelFiltro }: { nivelFiltro?: NivelConfiancaDuplicado }) {
  const [descartados, setDescartados] = useState<Set<string>>(new Set());
  const [expandido, setExpandido] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  useEffect(() => setPagina(1), [nivelFiltro]);

  // UMA consulta para contatos e UMA para empresas — a detecção é global por
  // natureza (duplicata pode estar em qualquer página), então paginar no
  // servidor esconderia grupos. A paginação acontece sobre os GRUPOS já
  // formados, em memória.
  const {
    data: contatos = [],
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["duplicados", "contatos"],
    // `staleTime` (auditoria de fechamento, 2026-09-05): varredura COMPLETA de
    // `contatos` (~4.3k linhas) que rodava de novo a cada montagem da tela.
    // Seguro porque `invalidarCacheContatos` (cacheKeys.ts) invalida esta chave
    // em toda escrita de contato — `invalidateQueries` sempre força refetch,
    // independentemente do staleTime.
    staleTime: 2 * 60_000,
    queryFn: async () =>
      (await fetchAllRows<ContatoBruto>(
        "contatos",
        "id,nome,cargo,linkedin,linkedin_normalizado,email,telefone,empresa_id,area,senioridade,status,responsavel_id,fonte,created_at",
      )) ?? [],
  });

  // Chave compartilhada com Contatos/Interações/Negócios/etc — fonte única em
  // useEmpresasMin (auditoria de métricas, 2026-09-02): antes cada consumidor
  // definia sua própria queryFn sob a mesma chave; como o React Query faz
  // dedupe só pela chave, qual implementação populava o cache dependia da
  // ordem de montagem — ver comentário de useEmpresasMin.ts.
  const { data: empresas = [] } = useEmpresasMin();
  const empresaNome = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );

  // "id,nome" — mesmo select das demais páginas que compartilham ["responsaveis"].
  const { data: responsaveis = [] } = useResponsaveis();
  const respNome = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  // Campos de comparação — fonte única para dividir "o que diverge" (mostrado
  // sempre) de "o que é igual" (resumido numa linha só, ver divergenciaGrupo).
  const campos = useMemo(
    () => [
      { rotulo: "Empresa", valor: (c: ContatoDuplicavel) => c.empresaNome },
      { rotulo: "Cargo", valor: (c: ContatoDuplicavel) => c.cargo },
      { rotulo: "E-mail", valor: (c: ContatoDuplicavel) => c.email },
      { rotulo: "Telefone", valor: (c: ContatoDuplicavel) => c.telefone },
      {
        rotulo: "LinkedIn",
        valor: (c: ContatoDuplicavel) => (getLinkedinHref(c.linkedin) ? "sim" : null),
      },
      { rotulo: "Área", valor: (c: ContatoDuplicavel) => c.area },
      { rotulo: "Senioridade", valor: (c: ContatoDuplicavel) => c.senioridade },
      { rotulo: "Status", valor: (c: ContatoDuplicavel) => c.status },
      {
        rotulo: "Responsável",
        valor: (c: ContatoDuplicavel) => (c.responsavel_id ? respNome[c.responsavel_id] : null),
      },
      { rotulo: "Criado em", valor: (c: ContatoDuplicavel) => formatDateBR(c.created_at ?? null) },
    ],
    [respNome],
  );

  const grupos = useMemo(() => {
    const comEmpresa = contatos.map((c) => ({
      ...c,
      empresaNome: c.empresa_id ? (empresaNome[c.empresa_id] ?? null) : null,
    }));
    return detectarDuplicados(comEmpresa);
  }, [contatos, empresaNome]);

  const visiveis = useMemo(() => {
    const semDescartados = grupos.filter((g) => !descartados.has(g.chave));
    return nivelFiltro
      ? semDescartados.filter(
          (g) => NIVEL_POR_CLASSIFICACAO_DUPLICADO[g.classificacao] === nivelFiltro,
        )
      : semDescartados;
  }, [grupos, descartados, nivelFiltro]);

  // Vínculos (interações/tarefas/oportunidades/negócios) SÓ dos contatos dos
  // grupos exibidos — nunca da base inteira, e nunca uma consulta por linha.
  // Buscado para a PÁGINA inteira (não só o grupo aberto) porque o resumo
  // aparece já no cabeçalho recolhido de cada card.
  const idsVisiveis = useMemo(
    () =>
      visiveis
        .slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA)
        .flatMap((g) => g.contatos.map((c) => c.id))
        .sort(),
    [visiveis, pagina],
  );

  const { data: vinculos = {} as Vinculos } = useQuery({
    queryKey: ["duplicados", "vinculos", idsVisiveis],
    enabled: idsVisiveis.length > 0,
    queryFn: async () => {
      const [inter, tarefas, negocios] = await Promise.all([
        supabase.from("interacoes").select("contato_id").in("contato_id", idsVisiveis),
        supabase.from("tarefa_contatos").select("contato_id").in("contato_id", idsVisiveis),
        supabase.from("negocios_contatos").select("contato_id").in("contato_id", idsVisiveis),
      ]);
      const mapa: Vinculos = {};
      const somar = (
        linhas: { contato_id: string | null }[] | null,
        campo: "interacoes" | "tarefas" | "negocios",
      ) => {
        for (const l of linhas ?? []) {
          if (!l.contato_id) continue;
          mapa[l.contato_id] ??= { interacoes: 0, tarefas: 0, oportunidades: 0, negocios: 0 };
          mapa[l.contato_id][campo] += 1;
        }
      };
      somar(inter.data, "interacoes");
      somar(tarefas.data, "tarefas");
      somar(negocios.data, "negocios");
      // `oportunidades` não tem vínculo direto com contato no schema atual —
      // fica em zero em vez de inventar um número.
      return mapa;
    },
  });

  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  // Descartar grupos da última página reduz `totalPaginas` sem nunca reduzir
  // `pagina` sozinho — sem isso, a tela ficava em branco (página > total,
  // `daPagina` vazio) sem indicar o motivo (achado desta auditoria).
  useEffect(() => setPagina((p) => Math.min(p, totalPaginas)), [totalPaginas]);
  const daPagina = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  return (
    <>
      {/* Carregando, erro e vazio são estados SEPARADOS: erro de leitura não
          pode aparecer como "nenhum duplicado", que seria uma boa notícia falsa.
          O vazio real é tratado abaixo, com EmptyState. */}
      <QueryState
        isLoading={isLoading}
        isError={isError}
        isEmpty={false}
        loadingLabel="Analisando a base de contatos…"
        errorLabel="Não foi possível carregar os contatos. A lista abaixo não reflete a base."
        onRetry={() => refetch()}
        isRetrying={isRefetching}
      />

      {!isLoading && !isError && (
        <>
          {visiveis.length === 0 ? (
            <EmptyState
              icon={CopyCheck}
              title="Nenhum grupo suspeito"
              description={
                nivelFiltro
                  ? "Nenhum grupo nesse nível de confiança agora — pode ter sido descartado nesta sessão ou a base mudou desde que você clicou no card."
                  : "Nenhum contato foi agrupado como possível duplicado. Nome igual sozinho não agrupa — é preciso LinkedIn, e-mail, telefone ou nome na mesma empresa."
              }
            />
          ) : (
            <div className="space-y-2">
              {daPagina.map((g) => {
                const principal = sugerirPrincipal(g, vinculos);
                const impacto = simularMesclagem(g, principal.id, vinculos);
                const aberto = expandido === g.chave;
                const { divergentes, iguais } = compararCampos(g, campos);
                return (
                  <Card key={g.chave} className={`border-l-4 ${FAIXA[g.classificacao]}`}>
                    {/* Densidade (refatoração de hierarquia visual, 2026-09-04):
                        CardHeader base tem p-6 — pesado demais para uma linha de
                        triagem. Override local p-3 (não o componente global, que
                        outras telas usam de propósito com o padding padrão). Três
                        regiões: IDENTIFICAÇÃO (badge+confiança+nomes), DIAGNÓSTICO
                        (evidências/conflitos) e AÇÕES (Comparar como ação primária
                        outline, "Não são duplicados" secundária/ghost — nunca o
                        mesmo peso visual). */}
                    <CardHeader className="gap-1 p-3 pb-2">
                      <CardTitle className="text-sm flex items-center justify-between flex-wrap gap-2">
                        <span className="inline-flex items-center gap-2 flex-wrap">
                          <Badge
                            variant="outline"
                            className={`${TOM[g.classificacao]} text-[10px]`}
                          >
                            {LABEL_CLASSIFICACAO_DUPLICADO[g.classificacao]}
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
                            Não são duplicados
                          </Button>
                        </span>
                      </CardTitle>
                      {/* Nomes visíveis mesmo recolhido — antes só apareciam clicando em
                          "Comparar", obrigando a abrir todo card só para saber QUEM é. */}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                        {g.contatos.map((c, i) => (
                          <span key={c.id} className="inline-flex items-center gap-1">
                            {i > 0 && <span className="text-muted-foreground">↔</span>}
                            <Link
                              to="/contatos/$id"
                              params={{ id: c.id }}
                              className="hover:underline hover:text-accent"
                            >
                              {c.nome}
                            </Link>
                            <OrigemLeadBadge fonte={(c as ContatoBruto).fonte} />
                            {c.id === principal.id && g.contatos.length > 1 && (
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
                            Campos iguais nos {g.contatos.length} registros:{" "}
                            {iguais.map((l) => `${l.rotulo} (${l.valorComum})`).join(", ")}.
                          </p>
                        )}
                        <div className="overflow-x-auto">
                          <Table>
                            <TableBody>
                              {divergentes.length === 0 ? (
                                <TableRow>
                                  <TableCell className="text-xs text-muted-foreground p-2">
                                    Nenhum campo diverge entre os registros — só o nome os separa.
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
                                        key={g.contatos[i].id}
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
                                {g.contatos.map((c) => {
                                  const v = vinculos[c.id];
                                  return (
                                    <TableCell key={c.id} className="text-xs text-muted-foreground">
                                      {v?.interacoes ?? 0} interações · {v?.tarefas ?? 0} tarefas ·{" "}
                                      {v?.negocios ?? 0} negócios
                                    </TableCell>
                                  );
                                })}
                              </TableRow>
                            </TableBody>
                          </Table>
                        </div>

                        {g.contatos.length > 1 && (
                          <div className="text-xs border rounded p-2 bg-muted/40 space-y-1">
                            <div className="font-medium">
                              Se mesclados em {principal.nome}: {impacto.interacoesMovidas}{" "}
                              interação(ões), {impacto.tarefasMovidas} tarefa(s) e{" "}
                              {impacto.negociosMovidos} negócio(s) passariam para o principal;{" "}
                              {impacto.duplicadosIds.length} registro(s) seriam arquivados.
                            </div>
                            {impacto.camposEmConflito.length > 0 && (
                              <div className="text-destructive">
                                Campos divergentes que exigiriam decisão:{" "}
                                {impacto.camposEmConflito.map((c) => c.campo).join(", ")}.
                              </div>
                            )}
                            <div className="text-muted-foreground">
                              Simulação — mesclagem real depende de uma RPC transacional ainda não
                              criada (proposta E).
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
 * Separa os campos de comparação em "divergentes" (aparecem sempre, é o que
 * importa pra decidir) e "iguais" (resumidos numa frase só) — nunca despejar
 * as duas coisas juntas na mesma tabela (achado de 2026-08-22: 13 linhas
 * fixas, a maioria idêntica entre os registros, "sem exagero de dados").
 */
function compararCampos(
  grupo: GrupoDuplicado,
  campos: { rotulo: string; valor: (c: ContatoDuplicavel) => string | null | undefined }[],
) {
  const linhas = campos.map((campo) => {
    const valores = grupo.contatos.map((c) => (campo.valor(c) ?? "").trim());
    const preenchidos = valores.filter(Boolean);
    const divergem = new Set(preenchidos).size > 1;
    return { rotulo: campo.rotulo, valores, divergem, valorComum: preenchidos[0] ?? "" };
  });
  return {
    divergentes: linhas.filter((l) => l.divergem),
    // Só entra no resumo quem tem ALGUM valor preenchido — campo vazio nos
    // dois registros não diz nada, não precisa aparecer em lugar nenhum.
    iguais: linhas.filter((l) => !l.divergem && l.valorComum),
  };
}

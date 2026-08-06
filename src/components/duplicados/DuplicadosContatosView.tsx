// ---------------------------------------------------------------------------
// Revisão de CONTATOS duplicados — extraído de src/routes/duplicados.tsx quando
// a rota passou a ter três abas (contatos, empresas, candidatos a alias).
//
// Nenhuma lógica mudou na extração: contato e empresa têm réguas de
// deduplicação DIFERENTES e deliberadamente separadas (ver duplicados.ts e
// duplicadosEmpresas.ts), então as duas revisões também ficam separadas.
// ---------------------------------------------------------------------------
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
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
import { CopyCheck, EyeOff } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { formatDateBR, getLinkedinHref } from "@/lib/crm/format";
import {
  detectarDuplicados,
  sugerirPrincipal,
  simularMesclagem,
  resumirDuplicados,
  LABEL_CLASSIFICACAO_DUPLICADO,
  type ContatoDuplicavel,
  type ClassificacaoDuplicado,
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

type ContatoBruto = ContatoDuplicavel & { empresa_id: string | null; fonte?: string | null };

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
 */
export function DuplicadosContatosView() {
  const [descartados, setDescartados] = useState<Set<string>>(new Set());
  const [expandido, setExpandido] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);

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
    queryFn: async () =>
      (await fetchAllRows<ContatoBruto>(
        "contatos",
        "id,nome,cargo,linkedin,linkedin_normalizado,email,telefone,empresa_id,area,senioridade,status,responsavel_id,fonte,created_at",
      )) ?? [],
  });

  // Chave compartilhada com Contatos/Interações/Negócios — mesmo select (id+nome).
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string }[];
    },
  });
  const empresaNome = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );

  // "id,nome" — mesmo select das demais páginas que compartilham ["responsaveis"].
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      const { data, error } = await supabase.from("responsaveis").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string }[];
    },
  });
  const respNome = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const grupos = useMemo(() => {
    const comEmpresa = contatos.map((c) => ({
      ...c,
      empresaNome: c.empresa_id ? (empresaNome[c.empresa_id] ?? null) : null,
    }));
    return detectarDuplicados(comEmpresa);
  }, [contatos, empresaNome]);

  const visiveis = useMemo(
    () => grupos.filter((g) => !descartados.has(g.chave)),
    [grupos, descartados],
  );
  const resumo = useMemo(() => resumirDuplicados(visiveis), [visiveis]);

  // Vínculos (interações/tarefas/oportunidades/negócios) SÓ dos contatos dos
  // grupos exibidos — nunca da base inteira, e nunca uma consulta por linha.
  const idsVisiveis = useMemo(
    () =>
      visiveis
        .slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA)
        .flatMap((g) => g.contatos.map((c) => c.id))
        .sort(),
    [visiveis, pagina],
  );

  const { data: vinculos = {} } = useQuery({
    queryKey: ["duplicados", "vinculos", idsVisiveis],
    enabled: idsVisiveis.length > 0,
    queryFn: async () => {
      const [inter, tarefas, negocios] = await Promise.all([
        supabase.from("interacoes").select("contato_id").in("contato_id", idsVisiveis),
        supabase.from("tarefa_contatos").select("contato_id").in("contato_id", idsVisiveis),
        supabase.from("negocios_contatos").select("contato_id").in("contato_id", idsVisiveis),
      ]);
      const mapa: Record<
        string,
        { interacoes: number; tarefas: number; oportunidades: number; negocios: number }
      > = {};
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
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
            <Indicador rotulo="Grupos suspeitos" valor={resumo.grupos} />
            <Indicador rotulo="Contatos envolvidos" valor={resumo.contatosEnvolvidos} />
            <Indicador
              rotulo="Confirmados"
              valor={resumo.porClassificacao.confirmado ?? 0}
              tom="destructive"
            />
            <Indicador rotulo="Homônimos" valor={resumo.porClassificacao.homonimo ?? 0} />
          </div>

          {visiveis.length === 0 ? (
            <EmptyState
              icon={CopyCheck}
              title="Nenhum grupo suspeito"
              description="Nenhum contato foi agrupado como possível duplicado. Nome igual sozinho não agrupa — é preciso LinkedIn, e-mail, telefone ou nome na mesma empresa."
            />
          ) : (
            <div className="space-y-3">
              {daPagina.map((g) => {
                const principal = sugerirPrincipal(g, vinculos);
                const impacto = simularMesclagem(g, principal.id, vinculos);
                const aberto = expandido === g.chave;
                return (
                  <Card key={g.chave}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center justify-between flex-wrap gap-2">
                        <span className="inline-flex items-center gap-2 flex-wrap">
                          <Badge
                            variant="outline"
                            className={`${TOM[g.classificacao]} text-[10px]`}
                          >
                            {LABEL_CLASSIFICACAO_DUPLICADO[g.classificacao]}
                          </Badge>
                          <span className="text-xs text-muted-foreground font-normal">
                            confiança {Math.round(g.confianca * 100)}% · {g.contatos.length}{" "}
                            registros
                          </span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => setExpandido(aberto ? null : g.chave)}
                            aria-expanded={aberto}
                          >
                            {aberto ? "Ocultar comparação" : "Comparar"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            title="Some da lista até recarregar a página — a decisão NÃO é salva (depende da proposta D)"
                            onClick={() => setDescartados((s) => new Set(s).add(g.chave))}
                          >
                            <EyeOff className="h-3.5 w-3.5 mr-1" />
                            Não são duplicados
                          </Button>
                        </span>
                      </CardTitle>
                      <div className="text-xs text-muted-foreground">
                        {g.evidencias.join(" · ") || "sem evidência forte"}
                        {g.conflitos.length > 0 && (
                          <span className="text-destructive">
                            {" "}
                            · conflitos: {g.conflitos.join(", ")}
                          </span>
                        )}
                      </div>
                    </CardHeader>

                    {aberto && (
                      <CardContent className="pt-0">
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="text-xs">Campo</TableHead>
                                {g.contatos.map((c) => (
                                  <TableHead key={c.id} className="text-xs">
                                    <span className="inline-flex items-center gap-1">
                                      <Link
                                        to="/contatos/$id"
                                        params={{ id: c.id }}
                                        className="hover:underline hover:text-accent"
                                      >
                                        {c.nome}
                                      </Link>
                                      <OrigemLeadBadge fonte={(c as ContatoBruto).fonte} />
                                      {c.id === principal.id && (
                                        <Badge
                                          variant="outline"
                                          className="text-[9px] bg-success/15 text-success border-success/30"
                                        >
                                          principal sugerido
                                        </Badge>
                                      )}
                                    </span>
                                  </TableHead>
                                ))}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              <Linha rotulo="Empresa" grupo={g} valor={(c) => c.empresaNome} />
                              <Linha rotulo="Cargo" grupo={g} valor={(c) => c.cargo} />
                              <Linha rotulo="E-mail" grupo={g} valor={(c) => c.email} />
                              <Linha rotulo="Telefone" grupo={g} valor={(c) => c.telefone} />
                              <Linha
                                rotulo="LinkedIn"
                                grupo={g}
                                valor={(c) => (getLinkedinHref(c.linkedin) ? "sim" : null)}
                              />
                              <Linha rotulo="Área" grupo={g} valor={(c) => c.area} />
                              <Linha rotulo="Senioridade" grupo={g} valor={(c) => c.senioridade} />
                              <Linha rotulo="Status" grupo={g} valor={(c) => c.status} />
                              <Linha
                                rotulo="Responsável"
                                grupo={g}
                                valor={(c) =>
                                  c.responsavel_id ? respNome[c.responsavel_id] : null
                                }
                              />
                              <Linha
                                rotulo="Criado em"
                                grupo={g}
                                valor={(c) => formatDateBR(c.created_at ?? null)}
                              />
                              <Linha
                                rotulo="Interações"
                                grupo={g}
                                valor={(c) => String(vinculos[c.id]?.interacoes ?? 0)}
                              />
                              <Linha
                                rotulo="Tarefas"
                                grupo={g}
                                valor={(c) => String(vinculos[c.id]?.tarefas ?? 0)}
                              />
                              <Linha
                                rotulo="Negócios"
                                grupo={g}
                                valor={(c) => String(vinculos[c.id]?.negocios ?? 0)}
                              />
                            </TableBody>
                          </Table>
                        </div>

                        <div className="mt-3 text-xs border rounded p-2 bg-muted/40 space-y-1">
                          <div className="font-medium">
                            Se estes registros fossem mesclados em {principal.nome}:
                          </div>
                          <div className="text-muted-foreground">
                            {impacto.interacoesMovidas} interação(ões), {impacto.tarefasMovidas}{" "}
                            tarefa(s) e {impacto.negociosMovidos} negócio(s) passariam para o
                            principal; {impacto.duplicadosIds.length} registro(s) seriam arquivados.
                          </div>
                          {impacto.camposEmConflito.length > 0 && (
                            <div className="text-destructive">
                              Campos divergentes que exigiriam decisão:{" "}
                              {impacto.camposEmConflito.map((c) => c.campo).join(", ")}.
                            </div>
                          )}
                          <div className="text-muted-foreground">
                            Simulação. A mesclagem depende de uma RPC transacional ainda não criada
                            — ver PROPOSTAS_BANCO.md, proposta E.
                          </div>
                        </div>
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

function Indicador({ rotulo, valor, tom }: { rotulo: string; valor: number; tom?: "destructive" }) {
  return (
    <div className="rounded border px-3 py-2">
      <div
        className={`text-lg font-semibold ${tom === "destructive" && valor > 0 ? "text-destructive" : ""}`}
      >
        {valor}
      </div>
      <div className="text-xs text-muted-foreground">{rotulo}</div>
    </div>
  );
}

/** Linha da comparação lado a lado; destaca quando os valores divergem. */
function Linha({
  rotulo,
  grupo,
  valor,
}: {
  rotulo: string;
  grupo: { contatos: ContatoDuplicavel[] };
  valor: (c: ContatoDuplicavel) => string | null | undefined;
}) {
  const valores = grupo.contatos.map((c) => (valor(c) ?? "").trim());
  const preenchidos = valores.filter(Boolean);
  const divergem = new Set(preenchidos).size > 1;
  return (
    <TableRow>
      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{rotulo}</TableCell>
      {grupo.contatos.map((c, i) => (
        <TableCell
          key={c.id}
          className={`text-xs ${divergem ? "text-destructive font-medium" : ""}`}
        >
          {valores[i] || "—"}
        </TableCell>
      ))}
    </TableRow>
  );
}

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
import { Building2, EyeOff } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { formatDateBR } from "@/lib/crm/format";
import {
  detectarDuplicadosEmpresas,
  sugerirEmpresaPrincipal,
  simularMesclagemEmpresas,
  resumirDuplicadosEmpresas,
  dominioDeWebsite,
  LABEL_CLASSIFICACAO_EMPRESA,
  type EmpresaDuplicavel,
  type ClassificacaoDuplicadoEmpresa,
  type VinculosEmpresa,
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

export function DuplicadosEmpresasView() {
  const [descartados, setDescartados] = useState<Set<string>>(new Set());
  const [expandido, setExpandido] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);

  // Base inteira: a duplicata pode estar em qualquer página, então paginar no
  // servidor esconderia grupos. A paginação acontece sobre os GRUPOS formados.
  const {
    data: empresas = [],
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["duplicados-empresas", "empresas"],
    queryFn: () =>
      fetchAllRows<EmpresaDuplicavel>(
        "empresas",
        "id,nome,nome_normalizado,website,linkedin,segmento,pais,estado,status,responsavel_id,created_at",
      ),
  });

  const grupos = useMemo(() => detectarDuplicadosEmpresas(empresas), [empresas]);
  const visiveis = useMemo(
    () => grupos.filter((g) => !descartados.has(g.chave)),
    [grupos, descartados],
  );
  const resumo = useMemo(() => resumirDuplicadosEmpresas(visiveis), [visiveis]);

  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const daPagina = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  // Vínculos SÓ das empresas dos grupos exibidos — 3 consultas agregadas,
  // nunca uma por linha.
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
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
            <Indicador rotulo="Grupos suspeitos" valor={resumo.grupos} />
            <Indicador rotulo="Empresas envolvidas" valor={resumo.empresasEnvolvidas} />
            <Indicador
              rotulo="Confirmadas"
              valor={resumo.porClassificacao.confirmado ?? 0}
              tom="destructive"
            />
            <Indicador rotulo="Ambíguas" valor={resumo.porClassificacao.ambiguo ?? 0} />
          </div>

          {visiveis.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Nenhuma empresa suspeita"
              description="Nenhum cadastro foi agrupado como possível duplicidade. Nome parecido sozinho não confirma — é preciso domínio, LinkedIn ou nome equivalente após normalizar."
            />
          ) : (
            <div className="space-y-3">
              {daPagina.map((g) => {
                const principal = sugerirEmpresaPrincipal(g, vinculos);
                const impacto = simularMesclagemEmpresas(g, principal.id, vinculos);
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
                            {LABEL_CLASSIFICACAO_EMPRESA[g.classificacao]}
                          </Badge>
                          <span className="text-xs text-muted-foreground font-normal">
                            confiança {Math.round(g.confianca * 100)}% · {g.empresas.length}{" "}
                            cadastros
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
                            Não são duplicadas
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
                                {g.empresas.map((e) => (
                                  <TableHead key={e.id} className="text-xs">
                                    <span className="inline-flex items-center gap-1 flex-wrap">
                                      <Link
                                        to="/empresas/$id"
                                        params={{ id: e.id }}
                                        className="hover:underline hover:text-accent"
                                      >
                                        {e.nome}
                                      </Link>
                                      {e.id === principal.id && (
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
                              <Linha
                                rotulo="Domínio"
                                grupo={g}
                                valor={(e) => dominioDeWebsite(e.website)}
                              />
                              <Linha rotulo="Website" grupo={g} valor={(e) => e.website} />
                              <Linha rotulo="LinkedIn" grupo={g} valor={(e) => e.linkedin} />
                              <Linha rotulo="Segmento" grupo={g} valor={(e) => e.segmento} />
                              <Linha rotulo="País" grupo={g} valor={(e) => e.pais} />
                              <Linha rotulo="Estado" grupo={g} valor={(e) => e.estado} />
                              <Linha rotulo="Situação" grupo={g} valor={(e) => e.status} />
                              <Linha
                                rotulo="Criada em"
                                grupo={g}
                                valor={(e) => formatDateBR(e.created_at ?? null)}
                              />
                              <Linha
                                rotulo="Contatos"
                                grupo={g}
                                valor={(e) => String(vinculos[e.id]?.contatos ?? 0)}
                              />
                              <Linha
                                rotulo="Oportunidades"
                                grupo={g}
                                valor={(e) => String(vinculos[e.id]?.oportunidades ?? 0)}
                              />
                              <Linha
                                rotulo="Negócios"
                                grupo={g}
                                valor={(e) => String(vinculos[e.id]?.negocios ?? 0)}
                              />
                            </TableBody>
                          </Table>
                        </div>

                        <div className="mt-3 text-xs border rounded p-2 bg-muted/40 space-y-1">
                          <div className="font-medium">
                            Se estes cadastros fossem mesclados em {principal.nome}:
                          </div>
                          <div className="text-muted-foreground">
                            {impacto.contatosMovidos} contato(s), {impacto.oportunidadesMovidas}{" "}
                            oportunidade(s) e {impacto.negociosMovidos} negócio(s) passariam para o
                            cadastro principal; {impacto.duplicadasIds.length} cadastro(s) seriam
                            arquivados.
                          </div>
                          {impacto.camposEmConflito.length > 0 && (
                            <div className="text-destructive">
                              Campos divergentes que exigiriam decisão:{" "}
                              {impacto.camposEmConflito.map((c) => c.campo).join(", ")}.
                            </div>
                          )}
                          <div className="text-muted-foreground">
                            Simulação. A mesclagem de empresas depende de uma RPC transacional ainda
                            não criada — ver PROPOSTAS_BANCO.md, proposta E.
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
  grupo: { empresas: EmpresaDuplicavel[] };
  valor: (e: EmpresaDuplicavel) => string | null | undefined;
}) {
  const valores = grupo.empresas.map((e) => (valor(e) ?? "").trim());
  const preenchidos = valores.filter(Boolean);
  const divergem = new Set(preenchidos).size > 1;
  return (
    <TableRow>
      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{rotulo}</TableCell>
      {grupo.empresas.map((e, i) => (
        <TableCell
          key={e.id}
          className={`text-xs ${divergem ? "text-destructive font-medium" : ""}`}
        >
          {valores[i] || "—"}
        </TableCell>
      ))}
    </TableRow>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader, QueryState } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { MultiSelectFilterList, ActiveFilterChip } from "@/components/FilterableColumnHeader";
import { UserPlus, ShieldAlert } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { AREAS, SENIORIDADES, FONTES, PRIORIDADE_CONTATO } from "@/lib/crm/constants";
import { STATUS_ABORDAGEM_OFICIAIS } from "@/lib/crm/situacao";
import {
  simularAtribuicao,
  FILTROS_ATRIBUICAO_VAZIO,
  LABEL_MOTIVO_EXCLUSAO,
  TAMANHO_LOTE_ATRIBUICAO,
  TAMANHO_AMOSTRA,
  type FiltrosAtribuicao,
  type ContatoAtribuivel,
} from "@/lib/crm/atribuicaoAssistida";

export const Route = createFileRoute("/atribuicao-assistida")({
  component: AtribuicaoAssistidaPage,
});

type ContatoBruto = ContatoAtribuivel & { empresa_id: string | null };

/**
 * Preview de atribuição de responsável em lote — SÓ PREVIEW.
 *
 * 3.063 dos 3.165 contatos não têm responsável (volumetria de 2026-08-05).
 * Sem responsável ninguém responde pelo contato e o registro de interação
 * bloqueia; resolver um a um não é viável nessa ordem de grandeza.
 *
 * Esta tela mostra exatamente o que uma atribuição FARIA — quantos, quais,
 * quais ficam de fora e por quê — e não executa nada. Atribuição em lote é
 * escrita em dado real e exige autorização explícita do usuário (CLAUDE.md,
 * Seção 4). O contrato de execução (lotes pequenos, idempotência, resultado por
 * contato, retentativa e reversão) já está pronto e testado em
 * src/lib/crm/atribuicaoAssistida.ts, para que a autorização não venha
 * acompanhada de código improvisado.
 */
function AtribuicaoAssistidaPage() {
  const [filtros, setFiltros] = useState<FiltrosAtribuicao>(FILTROS_ATRIBUICAO_VAZIO);
  const [responsavelId, setResponsavelId] = useState<string>("");

  const {
    data: contatos = [],
    isLoading,
    isError,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["atribuicao-assistida", "contatos"],
    // A base inteira: o preview precisa contar o universo real, não uma página.
    // Um número que parece global sem ser vale menos que número nenhum.
    queryFn: () =>
      fetchAllRows<ContatoBruto>(
        "contatos",
        "id,nome,status,responsavel_id,empresa_id,fonte,prioridade,area,senioridade",
      ),
  });

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string }[];
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      const { data, error } = await supabase.from("responsaveis").select("id,nome").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string }[];
    },
  });

  const empresaNome = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );

  const comEmpresa = useMemo(
    () =>
      contatos.map((c) => ({
        ...c,
        empresaNome: c.empresa_id ? (empresaNome[c.empresa_id] ?? null) : null,
      })),
    [contatos, empresaNome],
  );

  const preview = useMemo(() => simularAtribuicao(comEmpresa, filtros), [comEmpresa, filtros]);

  const responsavelEscolhido = responsaveis.find((r) => r.id === responsavelId) ?? null;
  const algumFiltro =
    filtros.empresas.length > 0 ||
    filtros.fontes.length > 0 ||
    filtros.status.length > 0 ||
    filtros.prioridades.length > 0 ||
    filtros.areas.length > 0 ||
    filtros.senioridades.length > 0;

  function alternar(campo: keyof FiltrosAtribuicao, valor: string) {
    setFiltros((f) => ({
      ...f,
      [campo]: f[campo].includes(valor)
        ? f[campo].filter((v) => v !== valor)
        : [...f[campo], valor],
    }));
  }

  return (
    <PageShell>
      <PageHeader
        title="Atribuição assistida de responsável"
        description="Simule a atribuição de um responsável a vários contatos de uma vez. Esta tela NÃO executa nada."
      />

      <QueryState
        isLoading={isLoading}
        isError={isError}
        isEmpty={false}
        loadingLabel="Carregando a base de contatos…"
        errorLabel="Não foi possível carregar os contatos. Os números abaixo não refletem a base."
        onRetry={() => refetch()}
        isRetrying={isRefetching}
      />

      {!isLoading && !isError && (
        <>
          {/* O aviso vem ANTES dos controles, não depois: quem chega aqui
              precisa saber o que a tela faz e o que ela não faz antes de
              começar a montar filtros. */}
          <div className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm flex gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-warning-foreground" />
            <div>
              <strong>Operação em lote — nada é executado aqui.</strong> Esta tela só descreve o que
              a atribuição faria. A execução altera dados reais de muitos contatos ao mesmo tempo e
              depende de autorização explícita. Contato que <em>já tem</em> responsável nunca é
              sobrescrito.
            </div>
          </div>

          <Card className="mb-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">1. Quem receberia os contatos</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Label htmlFor="resp-atribuicao" className="text-xs">
                Responsável
              </Label>
              <Select value={responsavelId} onValueChange={setResponsavelId}>
                <SelectTrigger id="resp-atribuicao" className="h-9 max-w-sm">
                  <SelectValue placeholder="Selecionar responsável" />
                </SelectTrigger>
                <SelectContent>
                  {responsaveis.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!responsavelId && (
                <p className="text-xs text-muted-foreground">
                  Sem responsável escolhido a simulação já funciona — mas nenhuma execução seria
                  possível. Responsável genérico não é uma opção: o dono do contato precisa ser uma
                  pessoa real.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="mb-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">2. Quais contatos</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <FiltroBloco
                  rotulo="Empresa"
                  valores={filtros.empresas}
                  opcoes={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                  onToggle={(v) => alternar("empresas", v)}
                />
                <FiltroBloco
                  rotulo="Origem"
                  valores={filtros.fontes}
                  opcoes={FONTES.map((f) => ({ value: f, label: f }))}
                  onToggle={(v) => alternar("fontes", v)}
                />
                <FiltroBloco
                  rotulo="Status"
                  valores={filtros.status}
                  opcoes={STATUS_ABORDAGEM_OFICIAIS.map((s) => ({ value: s, label: s }))}
                  onToggle={(v) => alternar("status", v)}
                />
                <FiltroBloco
                  rotulo="Prioridade"
                  valores={filtros.prioridades}
                  opcoes={PRIORIDADE_CONTATO.map((p) => ({ value: p, label: p }))}
                  onToggle={(v) => alternar("prioridades", v)}
                />
                <FiltroBloco
                  rotulo="Área"
                  valores={filtros.areas}
                  opcoes={AREAS.map((a) => ({ value: a, label: a }))}
                  onToggle={(v) => alternar("areas", v)}
                />
                <FiltroBloco
                  rotulo="Senioridade"
                  valores={filtros.senioridades}
                  opcoes={SENIORIDADES.map((s) => ({ value: s, label: s }))}
                  onToggle={(v) => alternar("senioridades", v)}
                />
              </div>

              {algumFiltro ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {filtros.empresas.map((id) => (
                    <ActiveFilterChip
                      key={`e-${id}`}
                      label={`Empresa: ${empresaNome[id] ?? "—"}`}
                      onRemove={() => alternar("empresas", id)}
                    />
                  ))}
                  {filtros.fontes.map((v) => (
                    <ActiveFilterChip
                      key={`f-${v}`}
                      label={`Origem: ${v}`}
                      onRemove={() => alternar("fontes", v)}
                    />
                  ))}
                  {filtros.status.map((v) => (
                    <ActiveFilterChip
                      key={`s-${v}`}
                      label={`Status: ${v}`}
                      onRemove={() => alternar("status", v)}
                    />
                  ))}
                  {filtros.prioridades.map((v) => (
                    <ActiveFilterChip
                      key={`p-${v}`}
                      label={`Prioridade: ${v}`}
                      onRemove={() => alternar("prioridades", v)}
                    />
                  ))}
                  {filtros.areas.map((v) => (
                    <ActiveFilterChip
                      key={`a-${v}`}
                      label={`Área: ${v}`}
                      onRemove={() => alternar("areas", v)}
                    />
                  ))}
                  {filtros.senioridades.map((v) => (
                    <ActiveFilterChip
                      key={`n-${v}`}
                      label={`Senioridade: ${v}`}
                      onRemove={() => alternar("senioridades", v)}
                    />
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-xs"
                    onClick={() => setFiltros(FILTROS_ATRIBUICAO_VAZIO)}
                  >
                    Limpar filtros
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Sem filtro nenhum, o universo é a base inteira sem responsável —{" "}
                  {preview.afetados.length} contatos.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">3. O que aconteceria</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Indicador
                  rotulo="Receberiam responsável"
                  valor={preview.afetados.length}
                  destaque
                />
                <Indicador
                  rotulo={LABEL_MOTIVO_EXCLUSAO.ja_tem_responsavel}
                  valor={preview.excluidos.ja_tem_responsavel}
                />
                <Indicador
                  rotulo={LABEL_MOTIVO_EXCLUSAO.fora_do_filtro}
                  valor={preview.excluidos.fora_do_filtro}
                />
                <Indicador rotulo={`Lotes de ${TAMANHO_LOTE_ATRIBUICAO}`} valor={preview.lotes} />
              </div>

              <p className="text-sm">
                {responsavelEscolhido ? (
                  <>
                    <strong>{preview.afetados.length}</strong> contato(s) passariam a ter{" "}
                    <strong>{responsavelEscolhido.nome}</strong> como responsável.
                  </>
                ) : (
                  <>
                    <strong>{preview.afetados.length}</strong> contato(s) seriam afetados. Escolha
                    um responsável acima para ver o texto completo da operação.
                  </>
                )}
              </p>

              {preview.afetados.length === 0 ? (
                <EmptyState
                  icon={UserPlus}
                  title="Nenhum contato seria afetado"
                  description="Ou o filtro não pegou ninguém, ou todos os contatos filtrados já têm responsável."
                />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Distribuicao titulo="Por empresa" itens={preview.porEmpresa} />
                    <Distribuicao titulo="Por status" itens={preview.porStatus} />
                    <Distribuicao titulo="Por área" itens={preview.porArea} />
                  </div>

                  <div>
                    <div className="text-xs text-muted-foreground mb-1">
                      Amostra dos primeiros {Math.min(TAMANHO_AMOSTRA, preview.afetados.length)} de{" "}
                      {preview.afetados.length} — confira antes de pedir a execução.
                    </div>
                    <div className="overflow-x-auto border rounded">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Contato</TableHead>
                            <TableHead className="text-xs">Empresa</TableHead>
                            <TableHead className="text-xs">Status</TableHead>
                            <TableHead className="text-xs">Área</TableHead>
                            <TableHead className="text-xs">Origem</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {preview.amostra.map((c) => (
                            <TableRow key={c.id}>
                              <TableCell className="text-xs">
                                <Link
                                  to="/contatos/$id"
                                  params={{ id: c.id }}
                                  className="hover:underline hover:text-accent"
                                >
                                  {c.nome}
                                </Link>
                              </TableCell>
                              <TableCell className="text-xs">{c.empresaNome ?? "—"}</TableCell>
                              <TableCell className="text-xs">{c.status}</TableCell>
                              <TableCell className="text-xs">{c.area ?? "—"}</TableCell>
                              <TableCell className="text-xs">{c.fonte ?? "—"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </>
              )}

              {/* O botão existe DESABILITADO de propósito: esconder a ação faria
                  parecer que a tela está incompleta. Mostrar desabilitado, com o
                  motivo, deixa claro que a execução é uma decisão pendente. */}
              <div className="flex items-center gap-3 pt-2 border-t">
                <Button disabled title="Execução não autorizada nesta versão">
                  Executar atribuição
                </Button>
                <span className="text-xs text-muted-foreground">
                  Desabilitado: atribuição em lote altera dados reais e depende de autorização
                  explícita. O contrato de execução (lotes de {TAMANHO_LOTE_ATRIBUICAO},
                  idempotência por <code>responsavel_id IS NULL</code>, resultado por contato,
                  retentativa só dos que falharem e reversão só do que esta execução atribuir) já
                  está pronto e testado.
                </span>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </PageShell>
  );
}

function FiltroBloco({
  rotulo,
  valores,
  opcoes,
  onToggle,
}: {
  rotulo: string;
  valores: string[];
  opcoes: { value: string; label: string }[];
  onToggle: (v: string) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium flex items-center gap-1.5">
        {rotulo}
        {valores.length > 0 && (
          <Badge variant="outline" className="text-[10px]">
            {valores.length}
          </Badge>
        )}
      </div>
      <div className="border rounded max-h-36 overflow-y-auto">
        <MultiSelectFilterList values={valores} options={opcoes} onToggle={onToggle} />
      </div>
    </div>
  );
}

function Indicador({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string;
  valor: number;
  destaque?: boolean;
}) {
  return (
    <div className={`rounded border px-3 py-2 ${destaque ? "border-accent/40 bg-accent/5" : ""}`}>
      <div className="text-lg font-semibold">{valor}</div>
      <div className="text-xs text-muted-foreground">{rotulo}</div>
    </div>
  );
}

/** Distribuição dos afetados — mostra se o filtro pegou o que se esperava. */
function Distribuicao({
  titulo,
  itens,
}: {
  titulo: string;
  itens: { chave: string; quantidade: number }[];
}) {
  const visiveis = itens.slice(0, 8);
  const resto = itens.length - visiveis.length;
  return (
    <div className="border rounded p-2">
      <div className="text-xs font-medium mb-1">{titulo}</div>
      {visiveis.length === 0 ? (
        <div className="text-xs text-muted-foreground">—</div>
      ) : (
        <ul className="space-y-0.5">
          {visiveis.map((i) => (
            <li key={i.chave} className="flex justify-between gap-2 text-xs">
              <span className="truncate" title={i.chave}>
                {i.chave}
              </span>
              <span className="text-muted-foreground shrink-0">{i.quantidade}</span>
            </li>
          ))}
          {resto > 0 && (
            <li className="text-xs text-muted-foreground">+{resto} outro(s) não listado(s)</li>
          )}
        </ul>
      )}
    </div>
  );
}

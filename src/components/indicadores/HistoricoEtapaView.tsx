import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { ListPagination } from "@/components/ListPagination";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { Users } from "lucide-react";
import { formatDateBR, sanitizeSearchText } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
  filtrarContatosQueAlcancaramEtapaNoPeriodo,
  contatoContaNaEtapaAtual,
  type ContatoComOrigemEtapa,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import { comSelectCorrecaoTransicaoStatus } from "@/lib/crm/schemaFlags";
import { useHistoricoTransicoes } from "@/hooks/useHistoricoTransicoes";

const PAGE_SIZE = 50;

type ContatoHistoricoEtapa = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string | null;
  status: string;
  linkedin: string | null;
  fonte: string | null;
  responsavel_id: string | null;
};
type Responsavel = { id: string; nome: string };

/**
 * Drill-down por trás dos cards "Convites enviados"/"Convites aceitos" (Controle BI,
 * Funil & Conversão) — mostra EXATAMENTE os contatos que
 * `filtrarContatosQueAlcancaramEtapa` conta, nunca uma segunda régua/consulta
 * que possa divergir do número do card. `etapa` decide o que "alcançar"
 * significa aqui (ver indicadores.ts para os 3 níveis de evidência:
 * comprovado por histórico real, comprovado por status atual que garante
 * deterministicamente a passagem, ou — só para "Conectado" — por um literal
 * LEGADO que só existe pós-conexão). `empresaId` (opcional) restringe ao
 * mesmo escopo "Por empresa" que o usuário estava vendo no card.
 *
 * `periodo` (opcional) troca a régua para a coorte histórica DATADA de
 * `calcularEntradasEtapaNoPeriodo` — drill-down por trás dos cards "Em
 * nutrição"/"Em agendamento"/"Em proposta" quando um período ESPECÍFICO está
 * selecionado (nunca "Todo o período"). Nível C (inferido, sem data) nunca
 * aparece neste modo — mesma régua do card, nunca uma segunda.
 *
 * SEM `periodo` ("Todo o período"), o comportamento depende de
 * `fonteAcumulado` (auditoria de fechamento da cadência, segunda revisão,
 * 2026-09-04 — a régua de "Todo o período" deixou de ser única):
 *   - `"statusAtual"` (default): SOMENTE o status ATUAL de cada contato
 *     (`contatoContaNaEtapaAtual`, indicadores.ts) — nunca histórico, nunca
 *     evento antigo, nunca regressão. Usada pelos cards do FUNIL sequencial
 *     de Performance Comercial (Convites Enviados/Aceitos, Em nutrição, Em
 *     agendamento, Agendado, Em proposta — /prospeccao-convites,
 *     /prospeccao-aceites, /estagio-funil para essas etapas).
 *   - `"historico"`: preserva o comportamento ORIGINAL — `filtrarContatosQueAlcancaramEtapa`
 *     (comprovado por histórico real OU inferência Nível C pela régua,
 *     imune a regressão sem correção explícita). Usada por features que
 *     genuinamente precisam de uma pergunta histórica, não do funil atual:
 *     "Contatos perdidos" (`/estagio-funil?etapa=Perdido` — "alguma vez
 *     alcançou Perdido, e status atual ainda é Perdido") e "Perdidos após
 *     agendamento" (`/perdidos-apos-agendamento` — "alcançou 'Em
 *     agendamento' um dia, comprovado por histórico, e foi perdido depois")
 *     — a resposta certa para as duas NUNCA pode vir do status atual sozinho
 *     (um contato Perdido, por definição, não está mais em nenhuma etapa da
 *     cadência ativa).
 *
 * `filtroAdicional` (opcional) refina a lista JÁ resolvida por `etapa`/
 * `periodo`/`fonteAcumulado` com um predicado extra do chamador (ex.: "e o
 * status atual é 'Perdido'") — nunca uma segunda régua de passagem.
 */
export function HistoricoEtapaView({
  titulo,
  descricao,
  etapa,
  colunaData,
  emptyDescription,
  empresaId,
  periodo,
  filtroAdicional,
  fonteAcumulado = "statusAtual",
}: {
  titulo: string;
  descricao: string;
  etapa: string;
  /** Rótulo da coluna de data da etapa — omitir para não exibir a coluna
   * nesta tabela (a data continua carregada e decidindo a ordenação "mais
   * recente primeiro" das linhas, só deixa de ocupar uma coluna própria). */
  colunaData?: string;
  emptyDescription: string;
  empresaId?: string;
  periodo?: { desde: Date; ate: Date };
  filtroAdicional?: (item: ContatoComOrigemEtapa<ContatoHistoricoEtapa>) => boolean;
  /** Só importa quando `periodo` está ausente ("Todo o período"). Ver doc da função. */
  fonteAcumulado?: "statusAtual" | "historico";
}) {
  const [busca, setBusca] = useState("");
  const [page, setPage] = useState(1);
  // TanStack Router não remonta este componente ao trocar só o search param
  // que muda `etapa`/`empresaId`/`periodo` (ex.: clicar em outro card do BI) —
  // sem isso, busca/página de uma etapa anterior continuavam aplicadas à
  // nova, escondendo resultados ou apontando para uma página que não existe
  // mais no novo conjunto (achado desta auditoria).
  useEffect(() => {
    setBusca("");
    setPage(1);
  }, [etapa, empresaId, periodo?.desde, periodo?.ate]);

  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
    refetch,
  } = useQuery({
    queryKey: ["historico-etapa-contatos"],
    // `staleTime` (auditoria de fechamento, 2026-09-05): varredura COMPLETA de
    // `contatos` (~4.3k linhas) que rodava de novo a cada montagem da tela.
    // Seguro porque `invalidarCacheContatos` (cacheKeys.ts) invalida esta chave
    // em toda escrita de contato — `invalidateQueries` sempre força refetch,
    // independentemente do staleTime.
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<ContatoHistoricoEtapa>(
        "contatos",
        "id,nome,empresa_id,cargo,status,linkedin,fonte,responsavel_id",
      ),
  });
  // Mesma varredura do Dashboard e de Indicadores Comerciais — fonte única
  // (auditoria de fechamento, 2026-09-05).
  const { data: historico = [], isLoading: historicoLoading } = useHistoricoTransicoes();
  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const isLoading = contatosLoading || historicoLoading;

  const sequenciasPorContato = useMemo(() => {
    const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
    return new Map(
      agruparHistoricoPorContato(historico, statusAtualReal).map((s) => [s.contatoId, s]),
    );
  }, [contatos, historico]);

  const contatosNoEscopo = useMemo(
    () => (empresaId ? contatos.filter((c) => c.empresa_id === empresaId) : contatos),
    [contatos, empresaId],
  );

  // MESMA função que gera o número do card — nunca uma segunda régua. Com
  // `periodo`, é a coorte histórica DATADA (calcularEntradasEtapaNoPeriodo
  // delega para a mesma `filtrarContatosQueAlcancaramEtapaNoPeriodo` usada
  // aqui). SEM `periodo` ("Todo o período"): SOMENTE status atual
  // (`contatoContaNaEtapaAtual`, indicadores.ts — regra de negócio
  // confirmada, auditoria de fechamento da cadência, 2026-09-04, segunda
  // revisão) — nunca histórico, nunca evento antigo. `data` sempre `null`
  // aqui (nenhum evento a datar — a UI já trata isso como "sem data
  // conhecida", mesmo tratamento de Nível C de sempre).
  const alcancaram = useMemo(() => {
    let base: ContatoComOrigemEtapa<ContatoHistoricoEtapa>[];
    if (periodo) {
      base = filtrarContatosQueAlcancaramEtapaNoPeriodo(
        contatosNoEscopo,
        sequenciasPorContato,
        etapa,
        periodo.desde,
        periodo.ate,
      );
    } else if (fonteAcumulado === "historico") {
      base = filtrarContatosQueAlcancaramEtapa(contatosNoEscopo, sequenciasPorContato, etapa);
    } else {
      base = contatosNoEscopo
        .filter((c) => contatoContaNaEtapaAtual(c.status, etapa))
        .map((c) => ({ contato: c, comprovado: true, data: null }));
    }
    return filtroAdicional ? base.filter(filtroAdicional) : base;
  }, [contatosNoEscopo, sequenciasPorContato, etapa, periodo, fonteAcumulado, filtroAdicional]);

  const linhas = useMemo(() => {
    const termo = sanitizeSearchText(busca).toLowerCase();
    const filtradas = termo
      ? alcancaram.filter(
          ({ contato }) =>
            contato.nome.toLowerCase().includes(termo) ||
            (contato.cargo ?? "").toLowerCase().includes(termo),
        )
      : alcancaram;
    // Mais recente primeiro; sem data conhecida (inferido) vai para o fim.
    return [...filtradas].sort((a, b) => {
      if (a.data && b.data) return new Date(b.data).getTime() - new Date(a.data).getTime();
      if (a.data) return -1;
      if (b.data) return 1;
      return 0;
    });
  }, [alcancaram, busca]);

  const total = linhas.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pagina = linhas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const numColunas = colunaData ? 5 : 4;

  return (
    <PageShell>
      <PageHeader
        title={titulo}
        description={
          isLoading
            ? "Carregando…"
            : contatosError
              ? "Erro ao carregar contatos — tente atualizar a página."
              : `${total} contato${total === 1 ? "" : "s"}`
        }
        actions={<VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">{descricao}</p>

      <Card className="p-2.5 mb-3">
        <DebouncedSearchInput
          value={busca}
          onDebouncedChange={(v) => {
            setBusca(v);
            setPage(1);
          }}
          placeholder="Buscar por nome ou cargo…"
        />
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Status atual</TableHead>
              {colunaData && <TableHead>{colunaData}</TableHead>}
              <TableHead>Responsável</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={numColunas} className="text-center text-muted-foreground py-8">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && contatosError && (
              <TableRow>
                <TableCell colSpan={numColunas} className="text-center text-destructive py-8">
                  Erro ao carregar contatos —{" "}
                  <button type="button" className="underline" onClick={() => refetch()}>
                    tentar novamente
                  </button>
                  .
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !contatosError && pagina.length === 0 && (
              <TableRow>
                <TableCell colSpan={numColunas}>
                  <EmptyState
                    icon={Users}
                    title="Nenhum contato encontrado."
                    description={emptyDescription}
                  />
                </TableCell>
              </TableRow>
            )}
            {pagina.map(({ contato: c, comprovado, data }) => (
              <TableRow key={c.id}>
                <TableCell className="text-sm">
                  <ContatoNomeLinkedin
                    id={c.id}
                    nome={c.nome}
                    linkedin={c.linkedin}
                    fonte={c.fonte}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  {c.empresa_id && empresaMap[c.empresa_id] ? (
                    <Link
                      to="/empresas/$id"
                      params={{ id: c.empresa_id }}
                      className="hover:underline hover:text-accent"
                    >
                      {empresaMap[c.empresa_id]}
                    </Link>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{c.status}</TableCell>
                {colunaData && (
                  <TableCell className="text-sm text-muted-foreground">
                    {data ? (
                      formatDateBR(data)
                    ) : (
                      <span title="Sem linha de histórico específica — o status atual comprova a passagem, mas não quando ela aconteceu (nunca inventamos uma data).">
                        sem data conhecida{comprovado ? "" : " (inferido)"}
                      </span>
                    )}
                  </TableCell>
                )}
                <TableCell className="text-sm">{respMap[c.responsavel_id ?? ""] ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </Card>
    </PageShell>
  );
}

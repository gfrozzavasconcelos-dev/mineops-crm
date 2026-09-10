import { createFileRoute } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Download, Copy } from "lucide-react";
import {
  toCSV,
  downloadCSV,
  parseCSV,
  validarTamanhoArquivoCSV,
  validarLinhasCSV,
} from "@/lib/crm/csv";
import { normalizarEtapaOportunidade } from "@/lib/crm/oportunidades";
import { hojeISO } from "@/lib/crm/atividades";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { inserirEmLotes } from "@/lib/crm/importLotes";
import { registrarTransicoesStatusEmLote } from "@/lib/crm/historico";
import {
  prepararLinhaContatoCSV,
  type LinhaContatoPreparada,
} from "@/lib/crm/prepararContatoImportacao";
import { protegerPatchServicosProduto, comSelectServicosProdutos } from "@/lib/crm/schemaFlags";
import {
  invalidarCacheContatos,
  invalidarCacheEmpresas,
  invalidarCacheOportunidades,
  invalidarCacheTarefas,
} from "@/lib/crm/cacheKeys";
import { formatarServicosProdutoCSV, normalizarSegmentoEmpresa } from "@/lib/crm/constants";
import { PreviewImportacao } from "@/components/importacao/PreviewImportacao";
import {
  explicarClassificacaoCargo,
  resumirClassificacaoLote,
  type ClassificacaoCargoExplicada,
  type ResumoClassificacaoLote,
} from "@/lib/crm/explicarClassificacaoCargo";
import {
  avaliarVinculoEmpresa,
  type ResultadoVinculoEmpresa,
  type EmpresaCandidataMin,
  LABEL_CONFIANCA_VINCULO,
} from "@/lib/crm/vinculoEmpresa";
import {
  analisarContatosParaImportar,
  analisarEmpresasParaImportar,
  resolverEmpresasDaImportacao,
  type ResultadoAnaliseContato,
  type ResultadoAnaliseEmpresa,
  type ResolucaoEmpresaImportacao,
  type EmpresaExistenteParaResolucao,
} from "@/lib/crm/dedupe";
import { normalizarEmpresaChaveComparacao } from "@/lib/crm/identidadeEmpresa";
import {
  resolverResponsavelPorPrimeiroNome,
  RESPONSAVEL_PADRAO_IMPORTACAO_NOME,
} from "@/lib/crm/responsaveis";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import { separarNovosParaRevisao, filtrarRevisaoMarcados } from "@/lib/crm/revisaoImportacao";
import { useResponsaveis } from "@/hooks/useResponsaveis";

export const Route = createFileRoute("/importar")({ component: ImportPage });

type PreviewContatos = {
  linhas: LinhaContatoPreparada[];
  resultados: ResultadoAnaliseContato[];
  /** Resolução de cada nome de empresa distinto do CSV (existing/new/ambiguous/invalid) — Seção 5/8 do pedido. */
  resolucoesEmpresa: ResolucaoEmpresaImportacao[];
  /**
   * Sugestões de empresa JÁ CADASTRADA para os nomes que a resolução exata
   * classificou como "new" (chave -> avaliação). Nunca vincula sozinho: existe
   * para o usuário ver a suspeita antes de criar uma empresa duplicada.
   */
  sugestoesEmpresa: Map<string, ResultadoVinculoEmpresa>;
  /** Classificação explicada de cada linha, na mesma ordem das linhas do CSV. */
  classificacoes: ClassificacaoCargoExplicada[];
  resumoClassificacao: ResumoClassificacaoLote;
};
type PreviewEmpresas = {
  linhas: { linha: number; nome: string; payload: Record<string, unknown> }[];
  resultados: ResultadoAnaliseEmpresa[];
};

function ImportPage() {
  const qc = useQueryClient();
  const [results, setResults] = useState<Record<string, string>>({});
  // Preview/dry-run antes de gravar (auditoria F-04) — nenhuma linha é importada até
  // o usuário revisar o resumo (novos/existentes/ambíguos/inválidos) e confirmar.
  const [previewContatos, setPreviewContatos] = useState<PreviewContatos | null>(null);
  const [previewEmpresas, setPreviewEmpresas] = useState<PreviewEmpresas | null>(null);
  const [importando, setImportando] = useState(false);
  // Seção 3/9 do pedido de 2026-08-12 — "Revisar antes de importar": linhas
  // (chave estável = número da linha do CSV) que o usuário DESMARCOU
  // manualmente. Vazio por padrão = todo contato em revisão vem marcado para
  // importar (a máquina recomenda, a exclusão por falta de fit é humana).
  // Reiniciado a cada novo dry-run (analisarContatos) — nunca persiste entre
  // arquivos diferentes nem grava preferência em lugar algum.
  const [revisaoDesmarcados, setRevisaoDesmarcados] = useState<Set<number>>(new Set());

  // `empresas` continua eager (98 linhas — payload irrelevante) e `contatos`
  // continua eager, mas com o SELECT MÍNIMO (auditoria de fechamento,
  // 2026-09-05): a lógica de importação só precisa de
  // `id,nome,linkedin,email,empresa_id` (é exatamente `ContatoExistenteMin`,
  // dedupe.ts) para dedupe, empMap/contMap e resolução por nome. As outras 10
  // colunas serviam SÓ a `exportContatos`/`copyPorEmpresa` e agora vêm de uma
  // query própria com `enabled: false` + `refetch()` no clique — o mesmo
  // padrão que interações/tarefas/oportunidades já usavam neste arquivo.
  //
  // Efeito medido: abrir /importar deixa de baixar 15 colunas × ~4.3k contatos
  // e passa a baixar 5. Não foi adiada por completo de propósito: 3 fluxos de
  // ESCRITA real (analisar contatos, importar tarefas, importar oportunidades)
  // dependem desse índice, e transformar a tela de importação inteira em
  // async-por-handler traria risco desproporcional ao ganho restante.
  //
  // queryKey isolada em ["importar", ...] (achado de performance/correção desta
  // tarefa): antes usava chaves "soltas" (["contatos"], ["empresas"],
  // ["oportunidades"], etc.) que colidiam com a query REAL de outras telas —
  // em especial ["oportunidades"], também usado pelo Kanban de /oportunidades
  // (que normaliza a etapa na leitura). Como o cache do React Query é
  // compartilhado por queryKey, visitar /importar podia deixar em cache uma
  // versão de "oportunidades" sem essa normalização, e /oportunidades
  // reaproveitaria esse cache (mesmo que por poucos segundos, até o staleTime
  // expirar) — corrigido isolando o namespace desta página.
  //
  // fetchAllRows (não select() direto): sem isso, tabelas com mais de 1000 linhas
  // (como contatos, com quase 2900 registros) ficam truncadas pelo limite padrão
  // do PostgREST, e a exportação/importação por nome (empMap/contMap) perde
  // registros silenciosamente.
  // Colunas explícitas (não `select("*")`) — só o que esta página de fato lê:
  // mapas id->nome, resolução por nome, dedup na análise de importação, e os
  // campos exportados em exportEmpresas/exportContatos. `select("*")` buscava
  // toda coluna de toda linha das duas maiores tabelas do banco por padrão,
  // mesmo quando a ação do usuário (ex.: só importar tarefas) não precisava
  // de nenhuma delas.
  const {
    data: empresas = [],
    isLoading: empresasLoading,
    isError: empresasError,
  } = useQuery({
    queryKey: ["importar", "empresas"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>(
        "empresas",
        "id,nome,pais,estado,segmento,porte,website,linkedin,status,prioridade",
      );
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
  } = useQuery({
    queryKey: ["importar", "contatos"],
    queryFn: async () => {
      // ContatoExistenteMin (dedupe.ts) + nada além disso.
      const rows = await fetchAllRows<Record<string, unknown>>(
        "contatos",
        "id,nome,linkedin,email,empresa_id",
      );
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  // Conjunto LARGO de contatos — só para exportar/copiar. `enabled: false`:
  // nunca roda no mount, só no clique (mesmo padrão de interações/tarefas/
  // oportunidades abaixo).
  const {
    isLoading: contatosExportLoading,
    isError: contatosExportError,
    refetch: refetchContatosExport,
  } = useQuery({
    queryKey: ["importar", "contatos-export"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>(
        "contatos",
        comSelectServicosProdutos(
          "id,nome,cargo,area,senioridade,linkedin,email,telefone,status,prioridade,canal_principal,fonte,proximo_followup,empresa_id",
        ),
      );
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  // Responsável padrão da importação (regra obrigatória, 2026-08-25, ver
  // prepararContatoImportacao.ts) — resolvido aqui (nunca hardcoded) para ser
  // passado como `responsavelIdImportacao` a TODA chamada de
  // prepararLinhaContatoCSV nesta página. Select mínimo — mesmo padrão de
  // useResponsavelAtual (useRegistrarInteracao.ts).
  // `useResponsaveis()` (chave ["responsaveis"], staleTime 5min) em vez de uma
  // chave própria: a query aqui era byte-idêntica à do hook, e a MESMA chave
  // ["importar","responsaveis"] tinha DOIS queryFn diferentes (este e o de
  // ImportarContatosEmpresaDialog, que usava fetchAllRows sem `.order`) —
  // exatamente a classe de bug que useRegistrarInteracao documenta.
  const { data: responsaveis = [] } = useResponsaveis();
  const responsavelImportacao = useMemo(
    () => resolverResponsavelPorPrimeiroNome(responsaveis, RESPONSAVEL_PADRAO_IMPORTACAO_NOME),
    [responsaveis],
  );
  // `interacoes`/`tarefas`/`oportunidades` (os arrays completos, não os mapas por
  // id) só alimentam o respectivo botão "Exportar X" desta página — nenhum
  // handler de importação os lê. `enabled: false` + `refetch()` no clique evita
  // buscar as 3 tabelas inteiras (achado de performance desta tarefa) só por
  // abrir /importar para, por exemplo, exportar contatos ou importar tarefas.
  const {
    isLoading: interacoesLoading,
    isError: interacoesError,
    refetch: refetchInteracoes,
  } = useQuery({
    queryKey: ["importar", "interacoes"],
    enabled: false,
    queryFn: async () => {
      // Colunas explícitas (achado da auditoria global): só as usadas pelo
      // sort acima e por exportInteracoes abaixo.
      const rows = await fetchAllRows<Record<string, unknown>>(
        "interacoes",
        "data,contato_id,empresa_id,canal,tipo,resumo,resultado,proxima_acao,proximo_followup",
      );
      return rows.sort((a, b) => String(b.data).localeCompare(String(a.data)));
    },
  });
  const {
    isLoading: tarefasLoading,
    isError: tarefasError,
    refetch: refetchTarefas,
  } = useQuery({
    queryKey: ["importar", "tarefas"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>(
        "tarefas",
        "titulo,tipo,contato_id,empresa_id,data_vencimento,prioridade,status,observacoes",
      );
      return rows.sort((a, b) =>
        String(a.data_vencimento ?? "9999").localeCompare(String(b.data_vencimento ?? "9999")),
      );
    },
  });
  const {
    isLoading: oportunidadesLoading,
    isError: oportunidadesError,
    refetch: refetchOportunidades,
  } = useQuery({
    queryKey: ["importar", "oportunidades"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>(
        "oportunidades",
        "nome,empresa_id,contato_id,etapa,valor_estimado,probabilidade,data_abertura,data_prevista_fechamento,proxima_acao,observacoes",
      );
      return rows.sort((a, b) => String(b.data_abertura).localeCompare(String(a.data_abertura)));
    },
  });

  const empMap = useMemo(
    () =>
      Object.fromEntries(
        (empresas as Array<{ id: string; nome: string }>).map((e) => [e.id, e.nome]),
      ),
    [empresas],
  );
  const contMap = useMemo(
    () =>
      Object.fromEntries(
        (contatos as Array<{ id: string; nome: string }>).map((c) => [c.id, c.nome]),
      ),
    [contatos],
  );
  const empresaIdByName = useMemo(
    () =>
      Object.fromEntries(
        (empresas as Array<{ id: string; nome: string }>).map((e) => [
          e.nome.toLowerCase().trim(),
          e.id,
        ]),
      ),
    [empresas],
  );
  const contatoIdByName = useMemo(
    () =>
      Object.fromEntries(
        (contatos as Array<{ id: string; nome: string }>).map((c) => [
          c.nome.toLowerCase().trim(),
          c.id,
        ]),
      ),
    [contatos],
  );

  /**
   * REGRA COMERCIAL PERMANENTE (2026-08-12): fit comercial nunca exclui
   * automaticamente um contato novo e tecnicamente válido da importação.
   * Cargo/área/senioridade/prioridade só podem SINALIZAR revisão humana —
   * reaproveita `precisaRevisaoComercial` (explicarClassificacaoCargo.ts,
   * por sua vez reaproveitando `classificarContato` de classify.ts; nenhuma
   * régua nova é criada aqui). Cada "novo" da deduplicação (dedupe.ts, nunca
   * alterada nesta tarefa) cai em exatamente um dos dois grupos abaixo —
   * nunca nos dois, nunca em nenhum.
   */
  const analiseNovos = useMemo(() => {
    const porLinhaClassificacao = new Map<number, ClassificacaoCargoExplicada>(
      (previewContatos?.classificacoes ?? []).map((c, idx) => [idx + 2, c]),
    );
    const porLinhaPreparada = new Map<number, LinhaContatoPreparada>(
      (previewContatos?.linhas ?? []).map((l) => [l.linha, l]),
    );
    const { normais, revisao } = separarNovosParaRevisao(
      previewContatos?.resultados ?? [],
      porLinhaClassificacao,
    );
    return { normais, revisao, porLinhaClassificacao, porLinhaPreparada };
  }, [previewContatos]);

  const revisaoMarcados = useMemo(
    () => filtrarRevisaoMarcados(analiseNovos.revisao, revisaoDesmarcados),
    [analiseNovos.revisao, revisaoDesmarcados],
  );

  /** Itens exibidos na seção "Revisar antes de importar" — Nome/Cargo/Empresa/motivo, nunca truncado (o usuário precisa poder marcar/desmarcar cada um). */
  const revisaoItensUI = useMemo(
    () =>
      analiseNovos.revisao.map((r) => {
        const prep = analiseNovos.porLinhaPreparada.get(r.linha);
        const cargo = prep?.payload ? String(prep.payload.cargo ?? "—") : "—";
        const empresaId = prep?.payload ? (prep.payload.empresa_id as string | null) : null;
        const empresa = empresaId ? empMap[empresaId] : prep?.empresaNovaPendente?.nomeExibicao;
        return {
          linha: r.linha,
          nome: r.nome,
          cargo,
          empresa,
          motivo:
            "Cargo sugere função de suporte (RH, Financeiro, Jurídico, Marketing, Administrativo ou similar) — baixa aderência comercial aparente. Revise e decida.",
        };
      }),
    [analiseNovos, empMap],
  );

  /** Amostra de "já existentes" (Seção 5) — Nome/Cargo/Empresa/critério, truncada para não pesar o preview com centenas de linhas. */
  const LIMITE_AMOSTRA_EXISTENTES = 15;
  const existentesResultados = useMemo(
    () => (previewContatos?.resultados ?? []).filter((r) => r.acao === "existente"),
    [previewContatos],
  );
  const existentesDetalheUI = useMemo(
    () =>
      existentesResultados.slice(0, LIMITE_AMOSTRA_EXISTENTES).map((r) => {
        const prep = analiseNovos.porLinhaPreparada.get(r.linha);
        const cargo = prep?.payload ? String(prep.payload.cargo ?? "") || undefined : undefined;
        const empresaId = prep?.payload ? (prep.payload.empresa_id as string | null) : null;
        const empresa = empresaId ? empMap[empresaId] : undefined;
        const criterio =
          r.metodo === "linkedin"
            ? "LinkedIn já cadastrado"
            : r.metodo === "email"
              ? "E-mail já cadastrado"
              : r.metodo === "nome+empresa"
                ? "Nome + Empresa já cadastrados"
                : "Correspondência encontrada";
        return { linha: r.linha, nome: r.nome, cargo, empresa, criterio };
      }),
    [existentesResultados, analiseNovos, empMap],
  );

  function alternarRevisaoLinha(linha: number) {
    setRevisaoDesmarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(linha)) novo.delete(linha);
      else novo.add(linha);
      return novo;
    });
  }
  function selecionarTodosRevisao() {
    setRevisaoDesmarcados(new Set());
  }
  function desmarcarTodosRevisao() {
    setRevisaoDesmarcados(new Set(analiseNovos.revisao.map((r) => r.linha)));
  }

  /**
   * Guarda comum de exportação: nunca gera um CSV parcial/vazio se a consulta ainda
   * está carregando ou falhou — nesses casos avisa com toast.error e não finge
   * sucesso. Ao exportar de verdade, informa o total exportado (Escopo 1 da
   * auditoria: usuário precisa saber quantos registros saíram no arquivo).
   */
  function tentarExportar(opts: {
    entidade: string;
    loading: boolean;
    error: boolean;
    rows: unknown[];
    linhas: () => Record<string, unknown>[];
    nomeArquivo: string;
  }) {
    if (opts.loading) {
      toast.error(
        `Ainda carregando ${opts.entidade} — aguarde a página terminar de carregar e tente de novo.`,
      );
      return;
    }
    if (opts.error) {
      toast.error(
        `Erro ao carregar ${opts.entidade} — não é possível exportar agora. Atualize a página e tente de novo.`,
      );
      return;
    }
    downloadCSV(opts.nomeArquivo, toCSV(opts.linhas()));
    toast.success(`${opts.rows.length} ${opts.entidade} exportado(s).`);
  }

  function exportEmpresas() {
    tentarExportar({
      entidade: "empresas",
      loading: empresasLoading,
      error: empresasError,
      rows: empresas,
      nomeArquivo: `empresas_${new Date().toISOString().slice(0, 10)}.csv`,
      linhas: () =>
        (empresas as Record<string, unknown>[]).map((e) => ({
          Nome: e.nome,
          País: e.pais,
          UF: e.estado,
          Segmento: e.segmento,
          Porte: e.porte,
          Status: e.status,
          Prioridade: e.prioridade,
          Website: e.website,
          LinkedIn: e.linkedin,
        })),
    });
  }
  async function exportContatos() {
    // Regra permanente de exportação de CONTATOS (docs/claude/importacao-exportacao.md):
    // exclui somente Status e Prioridade, mantém os demais campos seguros —
    // este ponto ainda os incluía ("[PENDENTE DE AJUSTE DE CÓDIGO]" documentado,
    // corrigido na auditoria global). Não se aplica à exportação de Empresas
    // (regra é específica de Contatos, sem menção equivalente para Empresas).
    const { data: linhasExport, error: erroExport } = await refetchContatosExport();
    const contatos = linhasExport ?? [];
    tentarExportar({
      entidade: "contatos",
      loading: contatosExportLoading,
      error: contatosExportError || !!erroExport,
      rows: contatos,
      nomeArquivo: `contatos_${new Date().toISOString().slice(0, 10)}.csv`,
      linhas: () =>
        (contatos as Record<string, unknown>[]).map((c) => ({
          Nome: c.nome,
          Empresa: empMap[c.empresa_id as string] ?? "",
          Cargo: c.cargo,
          Área: c.area,
          Senioridade: c.senioridade,
          LinkedIn: c.linkedin,
          Email: c.email,
          Telefone: c.telefone,
          Canal: c.canal_principal,
          Fonte: c.fonte,
          "Serviço/Produto": formatarServicosProdutoCSV(c.servicos_produtos as string[] | null),
          "Próx. follow-up": c.proximo_followup,
        })),
    });
  }
  /** interações/tarefas/oportunidades são lazy (enabled:false) — busca só ao exportar. */
  async function exportInteracoes() {
    const { data, error } = await refetchInteracoes();
    const interacoes = data ?? [];
    tentarExportar({
      entidade: "interações",
      loading: interacoesLoading,
      error: interacoesError || !!error,
      rows: interacoes,
      nomeArquivo: `interacoes_${new Date().toISOString().slice(0, 10)}.csv`,
      linhas: () =>
        (interacoes as Record<string, unknown>[]).map((i) => ({
          Data: i.data,
          Contato: contMap[i.contato_id as string] ?? "",
          Empresa: empMap[i.empresa_id as string] ?? "",
          Canal: i.canal,
          Tipo: i.tipo,
          Resumo: i.resumo,
          Resultado: i.resultado,
          "Próxima ação": i.proxima_acao,
          "Próx. follow-up": i.proximo_followup,
        })),
    });
  }
  async function exportTarefas() {
    const { data, error } = await refetchTarefas();
    const tarefas = data ?? [];
    tentarExportar({
      entidade: "tarefas",
      loading: tarefasLoading,
      error: tarefasError || !!error,
      rows: tarefas,
      nomeArquivo: `tarefas_${new Date().toISOString().slice(0, 10)}.csv`,
      linhas: () =>
        (tarefas as Record<string, unknown>[]).map((t) => ({
          Título: t.titulo,
          Tipo: t.tipo,
          Contato: contMap[t.contato_id as string] ?? "",
          Empresa: empMap[t.empresa_id as string] ?? "",
          Vencimento: t.data_vencimento,
          Prioridade: t.prioridade,
          Status: t.status,
          Observações: t.observacoes,
        })),
    });
  }
  async function exportOportunidades() {
    const { data, error } = await refetchOportunidades();
    const oportunidades = data ?? [];
    tentarExportar({
      entidade: "oportunidades",
      loading: oportunidadesLoading,
      error: oportunidadesError || !!error,
      rows: oportunidades,
      nomeArquivo: `oportunidades_${new Date().toISOString().slice(0, 10)}.csv`,
      linhas: () =>
        (oportunidades as Record<string, unknown>[]).map((o) => ({
          Nome: o.nome,
          Empresa: empMap[o.empresa_id as string] ?? "",
          Contato: contMap[o.contato_id as string] ?? "",
          Etapa: o.etapa,
          "Valor estimado": o.valor_estimado,
          "Probabilidade %": o.probabilidade,
          Abertura: o.data_abertura,
          "Previsão fechamento": o.data_prevista_fechamento,
          "Próxima ação": o.proxima_acao,
          Observações: o.observacoes,
        })),
    });
  }

  async function copyPorEmpresa() {
    // Precisa de cargo/status/prioridade — fora do select mínimo eager.
    const { data: linhasExport, error: erroExport } = await refetchContatosExport();
    if (erroExport) {
      toast.error("Erro ao carregar contatos — não foi possível montar a lista.");
      return;
    }
    const grupos: Record<string, string[]> = {};
    ((linhasExport ?? []) as Array<Record<string, unknown>>).forEach((c) => {
      const emp = empMap[c.empresa_id as string] ?? "SEM EMPRESA";
      if (!grupos[emp]) grupos[emp] = [];
      grupos[emp].push(
        `${emp} | ${c.nome} | ${c.cargo} | ${c.linkedin ?? ""} | ${c.status} | ${c.prioridade}`,
      );
    });
    const out = Object.keys(grupos)
      .sort()
      .map((emp) => `=== ${emp} ===\n${grupos[emp].join("\n")}`)
      .join("\n\n");
    navigator.clipboard.writeText(out);
    toast.success("Lista copiada agrupada por empresa");
  }

  /**
   * Etapa 1 (análise/preview, auditoria F-04): monta o payload de cada linha e
   * classifica contra os contatos já cadastrados (LinkedIn > e-mail > Nome+Empresa)
   * sem gravar nada no Supabase. O resumo (novos/existentes/ambíguos/inválidos)
   * fica em previewContatos até o usuário confirmar.
   */
  async function analisarContatos(file: File) {
    // Regra obrigatória da importação (2026-08-25) — bloqueia ANTES de ler o
    // arquivo se o responsável "Guilherme" não puder ser resolvido de forma
    // inequívoca em `responsaveis` (nunca importa com responsável nulo/errado
    // silenciosamente; nunca escolhe entre candidatos ambíguos sozinho).
    if (!responsavelImportacao) {
      toast.error(
        `Importação bloqueada: não foi possível identificar de forma inequívoca o responsável "${RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" cadastrado em Configurações → Responsáveis. Corrija o cadastro antes de importar.`,
      );
      return;
    }
    const erroTamanho = validarTamanhoArquivoCSV(file);
    if (erroTamanho) {
      toast.error(erroTamanho);
      return;
    }
    const text = await file.text();
    const rows = parseCSV(text);
    const erroLinhas = validarLinhasCSV(rows.length);
    if (erroLinhas) {
      toast.error(erroLinhas);
      return;
    }

    // Resolve TODOS os nomes de empresa do arquivo em memória, uma única vez
    // (Seção 6 do pedido) — nunca uma consulta por linha. Empresa ausente no
    // CRM nunca invalida o contato: vira "new" (será criada na confirmação).
    const nomesEmpresaCsv = rows.map((r) => r["Empresa"] ?? r["empresa"] ?? "");
    const resolucoesEmpresa = resolverEmpresasDaImportacao(
      nomesEmpresaCsv,
      empresas as EmpresaExistenteParaResolucao[],
    );
    const porChaveEmpresa = new Map(
      resolucoesEmpresa
        .filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null)
        .map((r) => [r.chave, r]),
    );
    const resolverEmpresaPorNome = (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
      const chave = normalizarEmpresaChaveComparacao(nomeCsv);
      if (!chave) {
        return {
          chave: null,
          nomeExibicao: nomeCsv.trim(),
          status: "invalid",
          empresaId: null,
          motivo: "Nome de empresa sem conteúdo útil (só pontuação/símbolos)",
        };
      }
      return porChaveEmpresa.get(chave) ?? null;
    };

    // VÍNCULO INTELIGENTE (src/lib/crm/vinculoEmpresa.ts): só para os nomes que
    // a resolução exata classificou como "new". Sem isto, "ERO BRASIL LTDA."
    // criaria uma empresa nova ao lado de "Ero Brasil" já cadastrada.
    //
    // Nada é vinculado automaticamente aqui: o resultado é SUGESTÃO com
    // evidência, e o usuário decide antes da gravação.
    const sugestoesEmpresa = new Map<string, ResultadoVinculoEmpresa>();
    for (const r of resolucoesEmpresa) {
      if (r.status !== "new" || !r.chave) continue;
      const avaliacao = avaliarVinculoEmpresa(r.nomeExibicao, empresas as EmpresaCandidataMin[]);
      if (avaliacao.candidatos.length > 0) sugestoesEmpresa.set(r.chave, avaliacao);
    }

    // CLASSIFICAÇÃO EXPLICADA: área principal, áreas adicionais, senioridade,
    // confiança e termos. O preview precisa dizer também o que NÃO será salvo —
    // `contatos.area` é singular, então área adicional é mostrada e descartada.
    const classificacoes = rows.map((r) =>
      explicarClassificacaoCargo(r["Cargo"] ?? r["cargo"] ?? ""),
    );
    const resumoClassificacao = resumirClassificacaoLote(classificacoes);

    let fallbackArea = 0,
      fallbackSenioridade = 0,
      statusNaoReconhecido = 0;
    const linhas: LinhaContatoPreparada[] = rows.map((r, idx) =>
      prepararLinhaContatoCSV(r, idx + 2, {
        resolverEmpresaPorNome,
        responsavelIdImportacao: responsavelImportacao.id,
      }),
    );
    for (const l of linhas) {
      if (l.fallbackArea) fallbackArea++;
      if (l.fallbackSenioridade) fallbackSenioridade++;
      if (l.statusNaoReconhecido) statusNaoReconhecido++;
    }

    const resultados = analisarContatosParaImportar(
      linhas
        .filter((l) => l.payload)
        .map((l) => ({
          linha: l.linha,
          nome: l.nome,
          linkedin: l.linkedin,
          email: l.email,
          empresaId: l.empresaId,
        })),
      contatos as Array<{
        id: string;
        nome: string;
        linkedin: string | null;
        email: string | null;
        empresa_id: string | null;
      }>,
    );
    // Linhas inválidas antes mesmo do dedup (nome vazio, empresa ambígua/inválida) entram no resumo também.
    // Empresa NOVA nunca produz uma linha inválida aqui — payload já vem preenchido (empresa_id só fica null até a confirmação).
    const invalidas: ResultadoAnaliseContato[] = linhas
      .filter((l) => !l.payload)
      .map((l) => ({ linha: l.linha, nome: l.nome, acao: "invalido", motivo: l.motivoInvalido }));

    setPreviewContatos({
      linhas,
      resultados: [...resultados, ...invalidas].sort((a, b) => a.linha - b.linha),
      resolucoesEmpresa,
      sugestoesEmpresa,
      classificacoes,
      resumoClassificacao,
    });
    // Novo dry-run — nenhuma decisão humana anterior deve sobreviver a um
    // arquivo diferente (Seção 3 do pedido: nunca salvar preferência negativa
    // permanentemente).
    setRevisaoDesmarcados(new Set());
    setResults((prev) => ({
      ...prev,
      contatosAvisos:
        (fallbackArea > 0
          ? `${fallbackArea} contato(s) sem indício claro de área no cargo — cairiam em "Outro" (revisar manualmente). `
          : "") +
        (fallbackSenioridade > 0
          ? `${fallbackSenioridade} contato(s) sem indício claro de senioridade no cargo — cairiam em "Outro" (revisar manualmente). `
          : "") +
        (statusNaoReconhecido > 0
          ? `${statusNaoReconhecido} contato(s) com status desconhecido — cairiam em "Não conectado" (revisar manualmente). `
          : ""),
    }));
  }

  /**
   * Etapa 2 (Seção 10 do pedido): grava só as linhas marcadas como "novo" no
   * preview — existentes/ambíguos/inválidos nunca são gravados. Ordem
   * obrigatória: (1) revalida empresas contra o estado FRESCO (evita corrida
   * com outra sessão entre o preview e agora); (2) cria só as que CONTINUAM
   * novas; (3) obtém os IDs criados; (4) monta o mapa chave->empresa_id; (5)
   * atribui empresa_id a cada contato; (6) só então cria os contatos; (7)
   * invalidação consolidada; (8) relatório. Nunca cria contato antes de ter o
   * empresa_id definitivo de sua empresa (nova ou existente).
   */
  async function confirmarImportarContatos() {
    if (!previewContatos) return;
    setImportando(true);
    try {
      await confirmarImportarContatosImpl();
    } catch (e) {
      toast.error(
        mensagemErroAmigavel(
          e,
          "Falha ao importar contatos. Nada foi gravado além do que o toast/relatório indicar.",
        ),
      );
    } finally {
      setImportando(false);
    }
  }

  // Corpo real da confirmação — extraído para que o try/finally acima sempre
  // libere o botão "Confirmar importação" mesmo se algum await abaixo lançar
  // (antes, uma falha de rede/Supabase no meio do fluxo deixava `importando`
  // travado em `true` para sempre, sem toast, exigindo recarregar a página).
  async function confirmarImportarContatosImpl() {
    if (!previewContatos) return;

    // (1) Revalida empresas contra o estado FRESCO do banco — outra sessão
    // pode ter criado a mesma empresa entre o preview e esta confirmação.
    const empresasFrescas = await fetchAllRows<{ id: string; nome: string }>("empresas", "id,nome");
    const nomesPendentes = previewContatos.resolucoesEmpresa
      .filter((r) => r.status === "new")
      .map((r) => r.nomeExibicao);
    const resolucoesFrescas = resolverEmpresasDaImportacao(nomesPendentes, empresasFrescas);

    const empresaIdPorChave = new Map<string, string>();
    for (const r of resolucoesFrescas) {
      if (r.status === "existing" && r.empresaId)
        empresaIdPorChave.set(r.chave as string, r.empresaId);
    }

    // (2) Cria em lote só as que CONTINUAM novas depois da revalidação.
    const aindaNovas = resolucoesFrescas.filter((r) => r.status === "new");
    let empresasCriadas = 0;
    const empresasComFalha: string[] = [];
    if (aindaNovas.length > 0) {
      const payloadsEmpresas = aindaNovas.map((r) => ({
        nome: r.nomeExibicao,
        status: "Não iniciada",
        prioridade: "Média",
      }));
      // (3) Insert em lote com retorno de linhas — precisa do id gerado.
      const { ok, linhas: linhasCriadas } = await inserirEmLotes("empresas", payloadsEmpresas, {
        retornarLinhas: true,
      });
      empresasCriadas = ok;
      // (4) Mapa chave->empresa_id a partir do nome realmente gravado.
      for (const linha of linhasCriadas) {
        const chave = normalizarEmpresaChaveComparacao(String(linha.nome ?? ""));
        if (chave && linha.id) empresaIdPorChave.set(chave, String(linha.id));
      }
      // Concorrência (Seção 12): um insert que falhou (ex.: outra sessão
      // criou a MESMA empresa entre a revalidação e este insert, disparando o
      // índice único de nome_normalizado) reconsulta uma última vez antes de
      // desistir — reaproveita a empresa da outra sessão em vez de duplicar
      // ou falhar a importação inteira sem necessidade.
      const semId = aindaNovas.filter((r) => !empresaIdPorChave.has(r.chave as string));
      if (semId.length > 0) {
        const reconsulta = await fetchAllRows<{ id: string; nome: string }>("empresas", "id,nome");
        const reresolvido = resolverEmpresasDaImportacao(
          semId.map((r) => r.nomeExibicao),
          reconsulta,
        );
        for (const r of reresolvido) {
          if (r.status === "existing" && r.empresaId)
            empresaIdPorChave.set(r.chave as string, r.empresaId);
          else empresasComFalha.push(r.nomeExibicao);
        }
      }
    }

    // (5) Atribui empresa_id final a cada contato — nunca cria um contato
    // cuja empresa dependente falhou (Seção 15: nunca vincula à empresa
    // errada, nunca deixa "sem empresa" por acidente/silêncio).
    //
    // REGRA DE 2026-08-12: "novo" sozinho não decide mais quem é gravado —
    // um "novo" sinalizado para revisão comercial (RH/Financeiro/Jurídico/
    // Marketing/Administrativo…) só entra se o usuário o manteve marcado na
    // seção "Revisar antes de importar". Todo "novo" SEM esse sinal continua
    // indo automaticamente, sem exigir revisão individual (Seção 4).
    const novos = [...analiseNovos.normais, ...revisaoMarcados];
    const porLinha = new Map(previewContatos.linhas.map((l) => [l.linha, l]));
    const linhasBloqueadasPorEmpresa: number[] = [];
    const payloads: Record<string, unknown>[] = [];
    for (const r of novos) {
      const l = porLinha.get(r.linha);
      if (!l?.payload) continue;
      let payload = l.payload;
      if (l.empresaNovaPendente) {
        const idResolvido = empresaIdPorChave.get(l.empresaNovaPendente.chave);
        if (!idResolvido) {
          linhasBloqueadasPorEmpresa.push(r.linha);
          continue;
        }
        payload = { ...payload, empresa_id: idResolvido };
      }
      payloads.push(protegerPatchServicosProduto(payload));
    }

    // (6) Só agora cria os contatos — todo empresa_id necessário já é conhecido.
    const contatosSemEmpresa = payloads.filter((p) => p.empresa_id === null).length;
    // `retornarLinhas: true` — precisa do `id` gerado por linha para gravar
    // exatamente 1 evento inicial de histórico por contato REALMENTE criado
    // (Seção 1 da auditoria de 2026-08-14). Nunca grava histórico a partir de
    // `payloads` (que inclui linhas que podem falhar no INSERT) — só a partir
    // do que o próprio banco confirmou ter inserido.
    const {
      ok,
      fail,
      linhas: contatosCriados,
    } = await inserirEmLotes("contatos", payloads, {
      retornarLinhas: true,
    });
    // `setImportando(false)` NÃO é chamado aqui de propósito (bug real corrigido
    // nesta auditoria): fazer isso reabilitava o botão "Confirmar importação"
    // enquanto `registrarTransicoesStatusEmLote`/invalidação/limpeza da prévia
    // ainda estavam em andamento — um segundo clique nessa janela reexecutava
    // esta função inteira com o MESMO `previewContatos`/`analiseNovos` (sem
    // dedupe novo contra o banco), duplicando contatos/empresas reais. O
    // wrapper `confirmarImportarContatos` já libera o botão no `finally`, só
    // depois que esta função termina de verdade.
    // Best-effort, em lote (1 INSERT, não N) — `origem_alteracao: "importacao"`
    // é o único valor deste enum já reservado para este fluxo (historico.ts)
    // e nunca usado antes. `statusAnterior: null` é o próprio fato: contato
    // não existia no CRM antes desta importação, nunca inventa uma etapa
    // anterior que ele não teve.
    await registrarTransicoesStatusEmLote(
      supabase,
      contatosCriados
        .filter((c) => c.id && c.status)
        .map((c) => ({
          contatoId: String(c.id),
          empresaId: (c.empresa_id as string | null) ?? null,
          statusAnterior: null,
          statusNovo: String(c.status),
          origemAlteracao: "importacao" as const,
        })),
    );

    const empresasReaproveitadas = resolucoesFrescas.filter((r) => r.status === "existing").length;
    const empresasAmbiguas = previewContatos.resolucoesEmpresa.filter(
      (r) => r.status === "ambiguous",
    ).length;

    // Excluídos manualmente da revisão (Seção 10) — nunca contados como
    // "inválido"/"ignorado": foi decisão humana explícita, não falta de fit
    // detectada pela máquina nem problema técnico.
    const revisaoExcluidosManualmente = analiseNovos.revisao.length - revisaoMarcados.length;

    // (8) Relatório detalhado (Seção 18) — nunca mostra sucesso antes do fim.
    setResults((prev) => ({
      ...prev,
      contatos:
        `Empresas: ${empresasCriadas} criada(s), ${empresasReaproveitadas} reaproveitada(s)` +
        (empresasComFalha.length > 0
          ? `, ${empresasComFalha.length} falharam (${empresasComFalha.join(", ")})`
          : "") +
        (empresasAmbiguas > 0 ? `, ${empresasAmbiguas} ambígua(s) (ignoradas)` : "") +
        `. Contatos: ${ok} criado(s)` +
        (contatosSemEmpresa > 0 ? ` (${contatosSemEmpresa} sem empresa vinculada)` : "") +
        (fail > 0 ? `, ${fail} falharam ao gravar` : "") +
        (linhasBloqueadasPorEmpresa.length > 0
          ? `, ${linhasBloqueadasPorEmpresa.length} não criado(s) por falha na empresa dependente (linhas ${linhasBloqueadasPorEmpresa.join(", ")})`
          : "") +
        (revisaoExcluidosManualmente > 0
          ? `, ${revisaoExcluidosManualmente} excluído(s) manualmente na revisão`
          : "") +
        `, ${previewContatos.resultados.filter((r) => r.acao === "existente").length} já existiam (ignorados)` +
        `, ${previewContatos.resultados.filter((r) => r.acao === "ambiguo").length} ambíguos (ignorados)` +
        `, ${previewContatos.resultados.filter((r) => r.acao === "conflito").length} em conflito de empresa (ignorados)` +
        `, ${previewContatos.resultados.filter((r) => r.acao === "invalido").length} inválidos (ignorados).`,
    }));
    setPreviewContatos(null);
    // (7) Invalidação consolidada — uma única vez ao final, nunca por linha.
    // Mesmo conjunto de invalidação usado por cadastro/edição/exclusão em
    // contatos/index.tsx (fonte única — antes esta tela invalidava só um
    // subconjunto, deixando os contadores "sem empresa"/"atividade vencida"/
    // "alta prioridade" desatualizados até o staleTime expirar sozinho).
    invalidarCacheContatos(qc);
    // Empresas novas criadas pelo próprio import — o conjunto de EMPRESAS é
    // outro (listagem/Dashboard/filtros/índice id->nome).
    if (empresasCriadas > 0) invalidarCacheEmpresas(qc);
    toast.success(
      `${ok} contatos importados${empresasCriadas > 0 ? `, ${empresasCriadas} empresas criadas` : ""}`,
    );
  }

  /** Etapa 1 (análise/preview): classifica cada linha por nome normalizado, sem gravar nada. */
  async function analisarEmpresas(file: File) {
    const erroTamanho = validarTamanhoArquivoCSV(file);
    if (erroTamanho) {
      toast.error(erroTamanho);
      return;
    }
    const text = await file.text();
    const rows = parseCSV(text);
    const erroLinhas = validarLinhasCSV(rows.length);
    if (erroLinhas) {
      toast.error(erroLinhas);
      return;
    }
    const linhas = rows.map((r, idx) => {
      const nome = (r["Nome"] ?? r["nome"] ?? "").trim();
      const segmentoRaw = r["Segmento"] ?? r["segmento"] ?? null;
      // Reconhece o segmento oficial mesmo sem acento/caixa correta (ex.: "Industria
      // Farmaceutica" -> "Indústria Farmacêutica"); mantém o texto original quando não
      // reconhecido, para não perder um valor legado fora da lista oficial.
      const segmento = normalizarSegmentoEmpresa(segmentoRaw) ?? segmentoRaw;
      return {
        linha: idx + 2,
        nome,
        payload: {
          nome,
          pais: r["País"] ?? r["Pais"] ?? r["pais"] ?? null,
          estado: r["UF"] ?? r["Estado"] ?? r["estado"] ?? null,
          segmento,
          porte: r["Porte"] ?? null,
          status: r["Status"] ?? "Não iniciada",
          prioridade: r["Prioridade"] ?? "Média",
          website: r["Website"] ?? null,
          linkedin: r["LinkedIn"] ?? r["linkedin"] ?? null,
        },
      };
    });
    const resultados = analisarEmpresasParaImportar(
      linhas.map((l) => ({ linha: l.linha, nome: l.nome })),
      empresas as Array<{ id: string; nome: string }>,
    );
    setPreviewEmpresas({ linhas, resultados });
  }

  /** Etapa 2: grava só as linhas marcadas como "nova" — existentes/ambíguas/inválidas nunca são gravadas. */
  async function confirmarImportarEmpresas() {
    if (!previewEmpresas) return;
    setImportando(true);
    try {
      await confirmarImportarEmpresasImpl();
    } catch (e) {
      toast.error(mensagemErroAmigavel(e, "Falha ao importar empresas."));
    } finally {
      setImportando(false);
    }
  }

  // Ver comentário equivalente em confirmarImportarContatosImpl.
  async function confirmarImportarEmpresasImpl() {
    if (!previewEmpresas) return;
    const novas = previewEmpresas.resultados.filter((r) => r.acao === "nova");
    const porLinha = new Map(previewEmpresas.linhas.map((l) => [l.linha, l]));
    const payloads = novas
      .map((r) => porLinha.get(r.linha)?.payload)
      .filter((p): p is Record<string, unknown> => !!p);
    const { ok, fail } = await inserirEmLotes("empresas", payloads);
    // Ver comentário em confirmarImportarContatosImpl — mesmo bug corrigido:
    // `setImportando(false)` fica só no `finally` do wrapper, nunca aqui.
    setResults((prev) => ({
      ...prev,
      empresas:
        `${ok} importadas, ${fail} falharam ao gravar, ` +
        `${previewEmpresas.resultados.filter((r) => r.acao === "existente").length} já existiam (ignoradas), ` +
        `${previewEmpresas.resultados.filter((r) => r.acao === "invalida" || r.acao === "ambigua").length} inválidas/ambíguas (ignoradas).`,
    }));
    setPreviewEmpresas(null);
    invalidarCacheEmpresas(qc);
    toast.success(`${ok} empresas importadas`);
  }

  async function importTarefas(file: File) {
    const erroTamanho = validarTamanhoArquivoCSV(file);
    if (erroTamanho) {
      toast.error(erroTamanho);
      return;
    }
    const text = await file.text();
    const rows = parseCSV(text);
    const erroLinhas = validarLinhasCSV(rows.length);
    if (erroLinhas) {
      toast.error(erroLinhas);
      return;
    }
    let invalidas = 0;
    const payloads: Record<string, unknown>[] = [];
    for (const r of rows) {
      const titulo = r["Título"] ?? r["Titulo"] ?? r["titulo"];
      if (!titulo?.trim()) {
        invalidas++;
        continue;
      }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      payloads.push({
        titulo: titulo.trim(),
        tipo: r["Tipo"] ?? null,
        empresa_id: empresaNome ? (empresaIdByName[empresaNome] ?? null) : null,
        contato_id: contatoNome ? (contatoIdByName[contatoNome] ?? null) : null,
        data_vencimento: r["Vencimento"] ?? null,
        prioridade: r["Prioridade"] ?? "Média",
        status: r["Status"] ?? "Aberta",
        observacoes: r["Observações"] ?? r["Observacoes"] ?? null,
      });
    }
    const { ok, fail } = await inserirEmLotes("tarefas", payloads);
    setResults((prev) => ({ ...prev, tarefas: `${ok} importadas, ${fail + invalidas} falharam.` }));
    invalidarCacheTarefas(qc);
    toast.success(`${ok} tarefas importadas`);
  }

  async function importOportunidades(file: File) {
    const erroTamanho = validarTamanhoArquivoCSV(file);
    if (erroTamanho) {
      toast.error(erroTamanho);
      return;
    }
    const text = await file.text();
    const rows = parseCSV(text);
    const erroLinhas = validarLinhasCSV(rows.length);
    if (erroLinhas) {
      toast.error(erroLinhas);
      return;
    }
    let invalidas = 0;
    const payloads: Record<string, unknown>[] = [];
    for (const r of rows) {
      const nome = r["Nome"] ?? r["nome"];
      if (!nome?.trim()) {
        invalidas++;
        continue;
      }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      payloads.push({
        nome: nome.trim(),
        empresa_id: empresaNome ? (empresaIdByName[empresaNome] ?? null) : null,
        contato_id: contatoNome ? (contatoIdByName[contatoNome] ?? null) : null,
        // Normaliza sempre — cobre tanto a ausência da coluna "Etapa" quanto valores
        // antigos/fora das 4 macroetapas oficiais (ex.: "Proposta enviada", herdado
        // da régua de 9 etapas anterior a 2026-08-27), garantindo que a oportunidade
        // importada nunca fique invisível no Kanban de /oportunidades (ver
        // src/lib/crm/oportunidades.ts).
        etapa: normalizarEtapaOportunidade(r["Etapa"]),
        valor_estimado: r["Valor estimado"] ? Number(r["Valor estimado"]) : null,
        probabilidade: r["Probabilidade %"] ? Number(r["Probabilidade %"]) : null,
        // hojeISO() — nunca new Date().toISOString().slice(0,10) (dia em UTC,
        // adianta a data perto da meia-noite em fuso negativo). Achado da
        // auditoria de 2026-08-13.
        data_abertura: r["Abertura"] ?? hojeISO(),
        data_prevista_fechamento: r["Previsão fechamento"] ?? null,
        proxima_acao: r["Próxima ação"] ?? r["Proxima acao"] ?? null,
        observacoes: r["Observações"] ?? null,
      });
    }
    // retornarLinhas: true (achado desta auditoria, mesmo padrão de
    // importOportunidades/contatosCriados) — precisamos do id real
    // devolvido pelo INSERT para registrar a etapa inicial no histórico;
    // nunca a partir de `payloads` (pode incluir linha que falhou).
    const { ok, fail, linhas } = await inserirEmLotes("oportunidades", payloads, {
      retornarLinhas: true,
    });
    // GAP corrigido na mesma auditoria: criação via CSV nunca registrava a
    // etapa inicial em historico_transicoes_oportunidade — mesmo gap já
    // corrigido para a criação manual (oportunidades.tsx:saveMut). Um INSERT
    // por linha criada (nunca a RPC, que exige uma linha já existente para
    // travar) — best-effort, nunca bloqueia a importação já confirmada.
    const criadas = linhas as {
      id: string;
      etapa: string | null;
      contato_id: string | null;
      empresa_id: string | null;
    }[];
    if (criadas.length > 0) {
      const historico = criadas
        .filter((o) => o.etapa)
        .map((o) => ({
          oportunidade_id: o.id,
          contato_id: o.contato_id,
          empresa_id: o.empresa_id,
          etapa_anterior: null,
          etapa_nova: o.etapa as string,
          origem_alteracao: "importacao",
        }));
      if (historico.length > 0) {
        const { error: erroHistorico } = await supabase
          .from("historico_transicoes_oportunidade")
          .insert(historico as never);
        if (erroHistorico)
          console.error(
            "[historico_transicoes_oportunidade] falha ao registrar etapa inicial da importação (não bloqueante)",
            erroHistorico,
          );
      }
    }
    setResults((prev) => ({
      ...prev,
      oportunidades: `${ok} importadas, ${fail + invalidas} falharam.`,
    }));
    invalidarCacheOportunidades(qc);
    toast.success(`${ok} oportunidades importadas`);
  }

  // Exportação e importação de empresas/tarefas/oportunidades permanecem
  // implementadas (exportEmpresas/exportContatos/exportInteracoes/
  // exportTarefas/exportOportunidades/copyPorEmpresa/analisarEmpresas/
  // confirmarImportarEmpresas/importTarefas/importOportunidades acima) —
  // só ficaram fora da interface desta página, que agora mostra unicamente
  // a importação de contatos (pedido de simplificação desta tarefa).
  return (
    <PageShell>
      <PageHeader
        title="Importar contatos"
        description="Envie um CSV de contatos. Um resumo aparece para você revisar, e NADA é gravado até você confirmar — inclusive as empresas novas."
      />
      <div className="max-w-2xl mx-auto space-y-3">
        {!responsavelImportacao && (
          <div className="text-sm rounded-md border border-destructive/40 bg-destructive/10 text-destructive px-3 py-2">
            Importação de contatos bloqueada: não foi possível identificar de forma inequívoca o
            responsável "{RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" cadastrado em Configurações →
            Responsáveis (regra obrigatória — todo contato importado precisa entrar com esse
            responsável). Corrija o cadastro e recarregue esta página.
          </div>
        )}
        <ImportCard
          title="Importar contatos"
          columns="Nome, Cargo, LinkedIn"
          note={
            'A coluna "Empresa" é opcional — se não vier no arquivo, o contato entra sem empresa vinculada.\n\n' +
            'Se a empresa vier no arquivo, ela só é criada NA CONFIRMAÇÃO, nunca antes. Se parecer com uma já cadastrada, ela não é criada em silêncio: entra em "Empresas novas com possível correspondência" para você decidir.\n\n' +
            "Área e Senioridade são identificados automaticamente pelo Cargo. Todo contato importado entra com Prioridade Média, produto de interesse SIMUL8, canal LinkedIn e responsável Guilherme — mesmo que o arquivo traga outro valor para essas colunas."
          }
          sample={
            "Nome,Cargo,LinkedIn\nExemplo Silva,Gerente de Planejamento,https://linkedin.com/in/exemplo"
          }
          sampleName="modelo_contatos.csv"
          onFile={analisarContatos}
          result={results.contatos}
          disabled={!responsavelImportacao}
        />
        {previewContatos && (
          <PreviewImportacao
            titulo="Prévia da importação de contatos"
            itens={[
              {
                label: "Analisados",
                qtd: previewContatos.resultados.length,
              },
              {
                // Novo SEM sinal de revisão comercial — vai automaticamente,
                // sem exigir seleção individual (Seção 4 do pedido).
                label: "Novos sem revisão (serão importados)",
                qtd: analiseNovos.normais.length,
                tone: "success",
              },
              {
                // Regra permanente: fit comercial NUNCA exclui automaticamente
                // — só sinaliza revisão humana. Ver "Revisar antes de
                // importar" abaixo para a lista individual.
                label: "Em revisão comercial (nenhum descartado)",
                qtd: analiseNovos.revisao.length,
                tone: analiseNovos.revisao.length > 0 ? "warning" : undefined,
              },
              {
                label: "Em revisão — marcados para importar",
                qtd: revisaoMarcados.length,
              },
              {
                label: "Serão criados ao confirmar",
                qtd: analiseNovos.normais.length + revisaoMarcados.length,
                tone: "success",
              },
              {
                label: "Já existentes (ignorados)",
                qtd: existentesResultados.length,
              },
              {
                label: "Empresas novas",
                qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "new").length,
                tone: "success",
              },
              {
                label: "Empresas existentes",
                qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "existing")
                  .length,
              },
              {
                label: "Empresas ambíguas",
                qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "ambiguous")
                  .length,
                tone: "warning",
              },
              // Empresa que seria criada nova, mas PARECE já existir. É o número
              // que evita duplicar cadastro por diferença de grafia.
              {
                label: "Empresas novas com possível correspondência (revisar)",
                qtd: previewContatos.sugestoesEmpresa.size,
                tone: "warning",
              },
              // CLASSIFICAÇÃO DE CARGO — o CRM calcula na importação; o CSV do
              // LinkedIn Scr não traz Área nem Senioridade de propósito.
              {
                label: 'Cargos sem indício de área (ficam em "Outro")',
                qtd: previewContatos.resumoClassificacao.semIndicio,
                tone: "warning",
              },
              // GAP corrigido nesta auditoria (achado real, não só drift de
              // teste): `contatos.area` é singular — quando o cargo sustenta
              // mais de uma área, só a principal é gravada. Esse contador
              // existia no modelo (comAreasNaoPersistidas,
              // explicarClassificacaoCargo.ts) mas tinha saído do preview —
              // sem ele, o usuário confirma a importação sem saber que uma
              // área adicional está sendo descartada.
              {
                label: "Cargos com área adicional que NÃO será salva",
                qtd: previewContatos.resumoClassificacao.comAreasNaoPersistidas,
                tone: "warning",
              },
              {
                label: "Senioridade indefinida",
                qtd: previewContatos.resumoClassificacao.senioridadeIndefinida,
              },
              {
                label: "Contatos sem empresa (serão importados sem vínculo)",
                qtd: previewContatos.linhas.filter(
                  (l) => l.payload && l.empresaId === null && !l.empresaNovaPendente,
                ).length,
              },
              {
                label: "Ambíguos (ignorados)",
                qtd: previewContatos.resultados.filter((r) => r.acao === "ambiguo").length,
                tone: "warning",
              },
              {
                label: "Em conflito de empresa (ignorados)",
                qtd: previewContatos.resultados.filter((r) => r.acao === "conflito").length,
                tone: "danger",
              },
              {
                label: "Inválidos (ignorados)",
                qtd: previewContatos.resultados.filter((r) => r.acao === "invalido").length,
                tone: "warning",
              },
            ]}
            empresasNovas={previewContatos.resolucoesEmpresa
              .filter((r) => r.status === "new")
              .map((r) => {
                const sug = r.chave ? previewContatos.sugestoesEmpresa.get(r.chave) : undefined;
                return {
                  nome: r.nomeExibicao,
                  quantidade: previewContatos.linhas.filter(
                    (l) => l.empresaNovaPendente?.chave === r.chave,
                  ).length,
                  sugestao: sug
                    ? {
                        confianca: sug.confianca,
                        rotulo: LABEL_CONFIANCA_VINCULO[sug.confianca],
                        candidatos: sug.candidatos.slice(0, 3).map((c) => ({
                          nome: c.nome,
                          evidencias: c.evidencias,
                        })),
                      }
                    : undefined,
                };
              })}
            revisao={{
              itens: revisaoItensUI,
              selecionados: new Set(revisaoMarcados.map((r) => r.linha)),
              onToggle: alternarRevisaoLinha,
              onSelecionarTodos: selecionarTodosRevisao,
              onDesmarcarTodos: desmarcarTodosRevisao,
            }}
            existentesDetalhe={existentesDetalheUI}
            existentesTotal={existentesResultados.length}
            amostraProblemas={previewContatos.resultados
              .filter((r) => r.acao === "ambiguo" || r.acao === "invalido" || r.acao === "conflito")
              .slice(0, 8)
              .map((r) => {
                const cargo = analiseNovos.porLinhaPreparada.get(r.linha)?.payload?.cargo;
                const identificacao = cargo ? `${r.nome || "—"} — ${cargo}` : r.nome || "—";
                return `Linha ${r.linha} (${identificacao}): ${r.motivo ?? r.acao}`;
              })}
            avisoExtra={`Todos os contatos acima entram com Prioridade Média, produto de interesse SIMUL8, canal LinkedIn e responsável Guilherme. ${results.contatosAvisos ?? ""}`.trim()}
            podeConfirmar={analiseNovos.normais.length > 0 || revisaoMarcados.length > 0}
            importando={importando}
            onConfirmar={confirmarImportarContatos}
            onCancelar={() => setPreviewContatos(null)}
          />
        )}
      </div>
    </PageShell>
  );
}

function ImportCard({
  title,
  columns,
  note,
  sample,
  sampleName,
  onFile,
  result,
  disabled,
}: {
  title: string;
  columns: string;
  note: string;
  sample: string;
  sampleName: string;
  onFile: (file: File) => void;
  result?: string;
  /** Bloqueia a seleção de arquivo (ex.: pré-requisito da regra de importação ainda não resolvido) — nunca some silenciosamente, quem renderiza é responsável por explicar o motivo ao lado. */
  disabled?: boolean;
}) {
  // useId (achado da auditoria global): ImportCard é reusável — um id fixo
  // arriscaria duplicação se a página um dia renderizar mais de uma instância
  // ao mesmo tempo.
  const inputId = useId();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-xs text-muted-foreground space-y-1 whitespace-pre-line leading-relaxed">
          <p>
            Colunas esperadas: <code>{columns}</code>.
          </p>
          {note}
        </div>
        <div>
          <Label htmlFor={inputId}>Arquivo CSV</Label>
          <Input
            id={inputId}
            type="file"
            accept=".csv"
            disabled={disabled}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
            }}
          />
        </div>
        {result && <div className="text-sm text-muted-foreground">{result}</div>}
        <div className="pt-1">
          <Button variant="outline" size="sm" onClick={() => downloadCSV(sampleName, sample)}>
            <Download className="h-4 w-4 mr-2" />
            Baixar modelo CSV
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

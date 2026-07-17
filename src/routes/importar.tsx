import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Download, Copy } from "lucide-react";
import { toCSV, downloadCSV, parseCSV } from "@/lib/crm/csv";
import { normalizarEtapaOportunidade } from "@/lib/crm/oportunidades";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { inserirEmLotes } from "@/lib/crm/importLotes";
import { prepararLinhaContatoCSV, type LinhaContatoPreparada } from "@/lib/crm/prepararContatoImportacao";
import { protegerPatchServicosProduto, comSelectServicosProdutos } from "@/lib/crm/schemaFlags";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { formatarServicosProdutoCSV, normalizarSegmentoEmpresa } from "@/lib/crm/constants";
import { PreviewImportacao } from "@/components/importacao/PreviewImportacao";
import {
  analisarContatosParaImportar, analisarEmpresasParaImportar, resolverEmpresasDaImportacao,
  type ResultadoAnaliseContato, type ResultadoAnaliseEmpresa,
  type ResolucaoEmpresaImportacao, type EmpresaExistenteParaResolucao,
} from "@/lib/crm/dedupe";
import { normalizarEmpresaChaveComparacao } from "@/lib/crm/identidadeEmpresa";

export const Route = createFileRoute("/importar")({ component: ImportPage });

type PreviewContatos = {
  linhas: LinhaContatoPreparada[];
  resultados: ResultadoAnaliseContato[];
  /** Resolução de cada nome de empresa distinto do CSV (existing/new/ambiguous/invalid) — Seção 5/8 do pedido. */
  resolucoesEmpresa: ResolucaoEmpresaImportacao[];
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

  // `empresas`/`contatos` continuam eager: quase toda ação desta página (analisar
  // qualquer CSV, exportar empresas/contatos, "Copiar por empresa") depende do
  // empMap/contMap montado a partir delas — adiar essas duas só empurraria a
  // mesma espera para o primeiro clique, sem reduzir o total buscado.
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
    data: empresas = [], isLoading: empresasLoading, isError: empresasError,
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
    data: contatos = [], isLoading: contatosLoading, isError: contatosError,
  } = useQuery({
    queryKey: ["importar", "contatos"],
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
  // `interacoes`/`tarefas`/`oportunidades` (os arrays completos, não os mapas por
  // id) só alimentam o respectivo botão "Exportar X" desta página — nenhum
  // handler de importação os lê. `enabled: false` + `refetch()` no clique evita
  // buscar as 3 tabelas inteiras (achado de performance desta tarefa) só por
  // abrir /importar para, por exemplo, exportar contatos ou importar tarefas.
  const {
    isLoading: interacoesLoading, isError: interacoesError, refetch: refetchInteracoes,
  } = useQuery({
    queryKey: ["importar", "interacoes"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("interacoes", "*");
      return rows.sort((a, b) => String(b.data).localeCompare(String(a.data)));
    },
  });
  const {
    isLoading: tarefasLoading, isError: tarefasError, refetch: refetchTarefas,
  } = useQuery({
    queryKey: ["importar", "tarefas"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("tarefas", "*");
      return rows.sort((a, b) => String(a.data_vencimento ?? "9999").localeCompare(String(b.data_vencimento ?? "9999")));
    },
  });
  const {
    isLoading: oportunidadesLoading, isError: oportunidadesError, refetch: refetchOportunidades,
  } = useQuery({
    queryKey: ["importar", "oportunidades"],
    enabled: false,
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("oportunidades", "*");
      return rows.sort((a, b) => String(b.data_abertura).localeCompare(String(a.data_abertura)));
    },
  });

  const empMap = useMemo(
    () => Object.fromEntries((empresas as Array<{ id: string; nome: string }>).map((e) => [e.id, e.nome])),
    [empresas],
  );
  const contMap = useMemo(
    () => Object.fromEntries((contatos as Array<{ id: string; nome: string }>).map((c) => [c.id, c.nome])),
    [contatos],
  );
  const empresaIdByName = useMemo(
    () => Object.fromEntries((empresas as Array<{ id: string; nome: string }>).map((e) => [e.nome.toLowerCase().trim(), e.id])),
    [empresas],
  );
  const contatoIdByName = useMemo(
    () => Object.fromEntries((contatos as Array<{ id: string; nome: string }>).map((c) => [c.nome.toLowerCase().trim(), c.id])),
    [contatos],
  );

  /**
   * Guarda comum de exportação: nunca gera um CSV parcial/vazio se a consulta ainda
   * está carregando ou falhou — nesses casos avisa com toast.error e não finge
   * sucesso. Ao exportar de verdade, informa o total exportado (Escopo 1 da
   * auditoria: usuário precisa saber quantos registros saíram no arquivo).
   */
  function tentarExportar(opts: {
    entidade: string; loading: boolean; error: boolean; rows: unknown[];
    linhas: () => Record<string, unknown>[]; nomeArquivo: string;
  }) {
    if (opts.loading) { toast.error(`Ainda carregando ${opts.entidade} — aguarde a página terminar de carregar e tente de novo.`); return; }
    if (opts.error) { toast.error(`Erro ao carregar ${opts.entidade} — não é possível exportar agora. Atualize a página e tente de novo.`); return; }
    downloadCSV(opts.nomeArquivo, toCSV(opts.linhas()));
    toast.success(`${opts.rows.length} ${opts.entidade} exportado(s).`);
  }

  function exportEmpresas() {
    tentarExportar({
      entidade: "empresas", loading: empresasLoading, error: empresasError, rows: empresas,
      nomeArquivo: `empresas_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (empresas as Record<string, unknown>[]).map((e) => ({
        Nome: e.nome, País: e.pais, UF: e.estado, Segmento: e.segmento,
        Porte: e.porte, Status: e.status, Prioridade: e.prioridade, Website: e.website, LinkedIn: e.linkedin,
      })),
    });
  }
  function exportContatos() {
    tentarExportar({
      entidade: "contatos", loading: contatosLoading, error: contatosError, rows: contatos,
      nomeArquivo: `contatos_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (contatos as Record<string, unknown>[]).map((c) => ({
        Nome: c.nome, Empresa: empMap[c.empresa_id as string] ?? "", Cargo: c.cargo, Área: c.area,
        Senioridade: c.senioridade, LinkedIn: c.linkedin, Email: c.email, Telefone: c.telefone,
        Status: c.status, Prioridade: c.prioridade, Canal: c.canal_principal, Fonte: c.fonte,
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
      entidade: "interações", loading: interacoesLoading, error: interacoesError || !!error, rows: interacoes,
      nomeArquivo: `interacoes_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (interacoes as Record<string, unknown>[]).map((i) => ({
        Data: i.data, Contato: contMap[i.contato_id as string] ?? "", Empresa: empMap[i.empresa_id as string] ?? "",
        Canal: i.canal, Tipo: i.tipo, Resumo: i.resumo, Resultado: i.resultado,
        "Próxima ação": i.proxima_acao, "Próx. follow-up": i.proximo_followup,
      })),
    });
  }
  async function exportTarefas() {
    const { data, error } = await refetchTarefas();
    const tarefas = data ?? [];
    tentarExportar({
      entidade: "tarefas", loading: tarefasLoading, error: tarefasError || !!error, rows: tarefas,
      nomeArquivo: `tarefas_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (tarefas as Record<string, unknown>[]).map((t) => ({
        Título: t.titulo, Tipo: t.tipo, Contato: contMap[t.contato_id as string] ?? "",
        Empresa: empMap[t.empresa_id as string] ?? "", Vencimento: t.data_vencimento,
        Prioridade: t.prioridade, Status: t.status, Observações: t.observacoes,
      })),
    });
  }
  async function exportOportunidades() {
    const { data, error } = await refetchOportunidades();
    const oportunidades = data ?? [];
    tentarExportar({
      entidade: "oportunidades", loading: oportunidadesLoading, error: oportunidadesError || !!error, rows: oportunidades,
      nomeArquivo: `oportunidades_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (oportunidades as Record<string, unknown>[]).map((o) => ({
        Nome: o.nome, Empresa: empMap[o.empresa_id as string] ?? "", Contato: contMap[o.contato_id as string] ?? "",
        Etapa: o.etapa, "Valor estimado": o.valor_estimado, "Probabilidade %": o.probabilidade,
        Abertura: o.data_abertura, "Previsão fechamento": o.data_prevista_fechamento,
        "Próxima ação": o.proxima_acao, Observações: o.observacoes,
      })),
    });
  }

  function copyPorEmpresa() {
    const grupos: Record<string, string[]> = {};
    (contatos as Array<Record<string, unknown>>).forEach((c) => {
      const emp = empMap[c.empresa_id as string] ?? "SEM EMPRESA";
      if (!grupos[emp]) grupos[emp] = [];
      grupos[emp].push(`${emp} | ${c.nome} | ${c.cargo} | ${c.linkedin ?? ""} | ${c.status} | ${c.prioridade}`);
    });
    const out = Object.keys(grupos).sort().map((emp) => `=== ${emp} ===\n${grupos[emp].join("\n")}`).join("\n\n");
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
    const text = await file.text();
    const rows = parseCSV(text);

    // Resolve TODOS os nomes de empresa do arquivo em memória, uma única vez
    // (Seção 6 do pedido) — nunca uma consulta por linha. Empresa ausente no
    // CRM nunca invalida o contato: vira "new" (será criada na confirmação).
    const nomesEmpresaCsv = rows.map((r) => r["Empresa"] ?? r["empresa"] ?? "");
    const resolucoesEmpresa = resolverEmpresasDaImportacao(
      nomesEmpresaCsv,
      empresas as EmpresaExistenteParaResolucao[],
    );
    const porChaveEmpresa = new Map(
      resolucoesEmpresa.filter((r): r is ResolucaoEmpresaImportacao & { chave: string } => r.chave !== null)
        .map((r) => [r.chave, r]),
    );
    const resolverEmpresaPorNome = (nomeCsv: string): ResolucaoEmpresaImportacao | null => {
      const chave = normalizarEmpresaChaveComparacao(nomeCsv);
      if (!chave) {
        return {
          chave: null, nomeExibicao: nomeCsv.trim(), status: "invalid", empresaId: null,
          motivo: "Nome de empresa sem conteúdo útil (só pontuação/símbolos)",
        };
      }
      return porChaveEmpresa.get(chave) ?? null;
    };

    let fallbackArea = 0, senioridadeInferida = 0, statusNaoReconhecido = 0, servicosProdutoInvalidos = 0;
    const linhas: LinhaContatoPreparada[] = rows.map((r, idx) =>
      prepararLinhaContatoCSV(r, idx + 2, { resolverEmpresaPorNome }),
    );
    for (const l of linhas) {
      if (l.fallbackArea) fallbackArea++;
      if (l.senioridadeInferida) senioridadeInferida++;
      if (l.statusNaoReconhecido) statusNaoReconhecido++;
      if (l.servicosProdutoInvalidos?.length) servicosProdutoInvalidos++;
    }

    const resultados = analisarContatosParaImportar(
      linhas.filter((l) => l.payload).map((l) => ({ linha: l.linha, nome: l.nome, linkedin: l.linkedin, email: l.email, empresaId: l.empresaId })),
      contatos as Array<{ id: string; nome: string; linkedin: string | null; email: string | null; empresa_id: string | null }>,
    );
    // Linhas inválidas antes mesmo do dedup (nome vazio, empresa ambígua/inválida) entram no resumo também.
    // Empresa NOVA nunca produz uma linha inválida aqui — payload já vem preenchido (empresa_id só fica null até a confirmação).
    const invalidas: ResultadoAnaliseContato[] = linhas
      .filter((l) => !l.payload)
      .map((l) => ({ linha: l.linha, nome: l.nome, acao: "invalido", motivo: l.motivoInvalido }));

    setPreviewContatos({ linhas, resultados: [...resultados, ...invalidas].sort((a, b) => a.linha - b.linha), resolucoesEmpresa });
    setResults((prev) => ({
      ...prev,
      contatosAvisos: (fallbackArea > 0 ? `${fallbackArea} contato(s) sem indício claro de área no cargo — cairiam em "Outro" (revisar manualmente). ` : "")
        + (senioridadeInferida > 0 ? `${senioridadeInferida} contato(s) com senioridade classificada automaticamente a partir do cargo. ` : "")
        + (statusNaoReconhecido > 0 ? `${statusNaoReconhecido} contato(s) com status desconhecido — cairiam em "Não abordado" (revisar manualmente). ` : "")
        + (servicosProdutoInvalidos > 0 ? `${servicosProdutoInvalidos} contato(s) com algum valor de Serviço/Produto não reconhecido — só o(s) valor(es) reconhecido(s) da célula é(são) aplicado(s) (revisar manualmente).` : ""),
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

    // (1) Revalida empresas contra o estado FRESCO do banco — outra sessão
    // pode ter criado a mesma empresa entre o preview e esta confirmação.
    const empresasFrescas = await fetchAllRows<{ id: string; nome: string }>("empresas", "id,nome");
    const nomesPendentes = previewContatos.resolucoesEmpresa
      .filter((r) => r.status === "new")
      .map((r) => r.nomeExibicao);
    const resolucoesFrescas = resolverEmpresasDaImportacao(nomesPendentes, empresasFrescas);

    const empresaIdPorChave = new Map<string, string>();
    for (const r of resolucoesFrescas) {
      if (r.status === "existing" && r.empresaId) empresaIdPorChave.set(r.chave as string, r.empresaId);
    }

    // (2) Cria em lote só as que CONTINUAM novas depois da revalidação.
    const aindaNovas = resolucoesFrescas.filter((r) => r.status === "new");
    let empresasCriadas = 0;
    const empresasComFalha: string[] = [];
    if (aindaNovas.length > 0) {
      const payloadsEmpresas = aindaNovas.map((r) => ({
        nome: r.nomeExibicao, status: "Não iniciada", prioridade: "Média",
      }));
      // (3) Insert em lote com retorno de linhas — precisa do id gerado.
      const { ok, linhas: linhasCriadas } = await inserirEmLotes("empresas", payloadsEmpresas, { retornarLinhas: true });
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
        const reresolvido = resolverEmpresasDaImportacao(semId.map((r) => r.nomeExibicao), reconsulta);
        for (const r of reresolvido) {
          if (r.status === "existing" && r.empresaId) empresaIdPorChave.set(r.chave as string, r.empresaId);
          else empresasComFalha.push(r.nomeExibicao);
        }
      }
    }

    // (5) Atribui empresa_id final a cada contato — nunca cria um contato
    // cuja empresa dependente falhou (Seção 15: nunca vincula à empresa
    // errada, nunca deixa "sem empresa" por acidente/silêncio).
    const novos = previewContatos.resultados.filter((r) => r.acao === "novo");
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
    const { ok, fail } = await inserirEmLotes("contatos", payloads);
    setImportando(false);

    const empresasReaproveitadas = resolucoesFrescas.filter((r) => r.status === "existing").length;
    const empresasAmbiguas = previewContatos.resolucoesEmpresa.filter((r) => r.status === "ambiguous").length;

    // (8) Relatório detalhado (Seção 18) — nunca mostra sucesso antes do fim.
    setResults((prev) => ({
      ...prev,
      contatos: `Empresas: ${empresasCriadas} criada(s), ${empresasReaproveitadas} reaproveitada(s)`
        + (empresasComFalha.length > 0 ? `, ${empresasComFalha.length} falharam (${empresasComFalha.join(", ")})` : "")
        + (empresasAmbiguas > 0 ? `, ${empresasAmbiguas} ambígua(s) (ignoradas)` : "")
        + `. Contatos: ${ok} criado(s)`
        + (fail > 0 ? `, ${fail} falharam ao gravar` : "")
        + (linhasBloqueadasPorEmpresa.length > 0 ? `, ${linhasBloqueadasPorEmpresa.length} não criado(s) por falha na empresa dependente (linhas ${linhasBloqueadasPorEmpresa.join(", ")})` : "")
        + `, ${previewContatos.resultados.filter((r) => r.acao === "existente").length} já existiam (ignorados)`
        + `, ${previewContatos.resultados.filter((r) => r.acao === "ambiguo").length} ambíguos (ignorados)`
        + `, ${previewContatos.resultados.filter((r) => r.acao === "conflito").length} em conflito de empresa (ignorados)`
        + `, ${previewContatos.resultados.filter((r) => r.acao === "invalido").length} inválidos (ignorados).`,
    }));
    setPreviewContatos(null);
    // (7) Invalidação consolidada — uma única vez ao final, nunca por linha.
    // Mesmo conjunto de invalidação usado por cadastro/edição/exclusão em
    // contatos/index.tsx (fonte única — antes esta tela invalidava só um
    // subconjunto, deixando os contadores "sem empresa"/"atividade vencida"/
    // "alta prioridade" desatualizados até o staleTime expirar sozinho).
    invalidarCacheContatos(qc);
    // Cache local desta página (empMap/contMap/exportação) — sem isso, exportar
    // contatos ou importar tarefas/oportunidades logo depois ainda veria a lista
    // de antes do import, até o staleTime de 30s expirar.
    qc.invalidateQueries({ queryKey: ["importar", "contatos"] });
    if (empresasCriadas > 0) {
      // Empresas novas criadas — atualiza listagem/Dashboard/filtros de empresa
      // e o cache local desta página, nunca só o de contatos.
      qc.invalidateQueries({ queryKey: ["empresas"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      qc.invalidateQueries({ queryKey: ["importar", "empresas"] });
    }
    toast.success(`${ok} contatos importados${empresasCriadas > 0 ? `, ${empresasCriadas} empresas criadas` : ""}`);
  }

  /** Etapa 1 (análise/preview): classifica cada linha por nome normalizado, sem gravar nada. */
  async function analisarEmpresas(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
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
    const novas = previewEmpresas.resultados.filter((r) => r.acao === "nova");
    const porLinha = new Map(previewEmpresas.linhas.map((l) => [l.linha, l]));
    const payloads = novas
      .map((r) => porLinha.get(r.linha)?.payload)
      .filter((p): p is Record<string, unknown> => !!p);
    const { ok, fail } = await inserirEmLotes("empresas", payloads);
    setImportando(false);
    setResults((prev) => ({
      ...prev,
      empresas: `${ok} importadas, ${fail} falharam ao gravar, `
        + `${previewEmpresas.resultados.filter((r) => r.acao === "existente").length} já existiam (ignoradas), `
        + `${previewEmpresas.resultados.filter((r) => r.acao === "invalida" || r.acao === "ambigua").length} inválidas/ambíguas (ignoradas).`,
    }));
    setPreviewEmpresas(null);
    qc.invalidateQueries({ queryKey: ["empresas"] });
    qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
    qc.invalidateQueries({ queryKey: ["importar", "empresas"] });
    toast.success(`${ok} empresas importadas`);
  }

  async function importTarefas(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let invalidas = 0;
    const payloads: Record<string, unknown>[] = [];
    for (const r of rows) {
      const titulo = r["Título"] ?? r["Titulo"] ?? r["titulo"];
      if (!titulo?.trim()) { invalidas++; continue; }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      payloads.push({
        titulo: titulo.trim(),
        tipo: r["Tipo"] ?? null,
        empresa_id: empresaNome ? empresaIdByName[empresaNome] ?? null : null,
        contato_id: contatoNome ? contatoIdByName[contatoNome] ?? null : null,
        data_vencimento: r["Vencimento"] ?? null,
        prioridade: r["Prioridade"] ?? "Média",
        status: r["Status"] ?? "Aberta",
        observacoes: r["Observações"] ?? r["Observacoes"] ?? null,
      });
    }
    const { ok, fail } = await inserirEmLotes("tarefas", payloads);
    setResults((prev) => ({ ...prev, tarefas: `${ok} importadas, ${fail + invalidas} falharam.` }));
    qc.invalidateQueries({ queryKey: ["tarefas"] });
    qc.invalidateQueries({ queryKey: ["dashboard", "tarefas"] });
    qc.invalidateQueries({ queryKey: ["atividades"] });
    toast.success(`${ok} tarefas importadas`);
  }

  async function importOportunidades(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let invalidas = 0;
    const payloads: Record<string, unknown>[] = [];
    for (const r of rows) {
      const nome = r["Nome"] ?? r["nome"];
      if (!nome?.trim()) { invalidas++; continue; }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      payloads.push({
        nome: nome.trim(),
        empresa_id: empresaNome ? empresaIdByName[empresaNome] ?? null : null,
        contato_id: contatoNome ? contatoIdByName[contatoNome] ?? null : null,
        // Normaliza sempre — cobre tanto a ausência da coluna "Etapa" quanto valores
        // antigos/fora da lista oficial (ex.: "Lead identificado", "Abordagem
        // iniciada"), garantindo que a oportunidade importada nunca fique invisível
        // no Kanban de /oportunidades (ver src/lib/crm/oportunidades.ts).
        etapa: normalizarEtapaOportunidade(r["Etapa"]),
        valor_estimado: r["Valor estimado"] ? Number(r["Valor estimado"]) : null,
        probabilidade: r["Probabilidade %"] ? Number(r["Probabilidade %"]) : null,
        data_abertura: r["Abertura"] ?? new Date().toISOString().slice(0, 10),
        data_prevista_fechamento: r["Previsão fechamento"] ?? null,
        proxima_acao: r["Próxima ação"] ?? r["Proxima acao"] ?? null,
        observacoes: r["Observações"] ?? null,
      });
    }
    const { ok, fail } = await inserirEmLotes("oportunidades", payloads);
    setResults((prev) => ({ ...prev, oportunidades: `${ok} importadas, ${fail + invalidas} falharam.` }));
    qc.invalidateQueries({ queryKey: ["oportunidades"] });
    qc.invalidateQueries({ queryKey: ["dashboard", "oportunidades"] });
    qc.invalidateQueries({ queryKey: ["atividades"] });
    toast.success(`${ok} oportunidades importadas`);
  }

  return (
    <PageShell>
      <PageHeader title="Importar / Exportar" description="CSV, cópia rápida e reaproveitamento entre planilhas." />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Exportar</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Button variant="outline" className="w-full justify-start" onClick={exportEmpresas}><Download className="h-4 w-4 mr-2" /> Exportar empresas (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={exportContatos}><Download className="h-4 w-4 mr-2" /> Exportar contatos (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={exportInteracoes}><Download className="h-4 w-4 mr-2" /> Exportar interações (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={exportTarefas}><Download className="h-4 w-4 mr-2" /> Exportar tarefas (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={exportOportunidades}><Download className="h-4 w-4 mr-2" /> Exportar oportunidades (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={copyPorEmpresa}><Copy className="h-4 w-4 mr-2" /> Copiar contatos agrupados por empresa</Button>
          </CardContent>
        </Card>
        <div className="space-y-3">
          <ImportCard
            title="Importar contatos"
            columns="Nome, Empresa, Cargo, Área, Senioridade, LinkedIn, Email, Telefone, Status abordagem, Prioridade, Canal, Canais de conversa, Fonte, Observações, Serviço/Produto"
            note='A empresa precisa existir cadastrada (pelo nome). Ao selecionar o arquivo, um resumo aparece para revisão — nada é gravado até confirmar. Status é normalizado automaticamente para os 8 status oficiais; "Canais de conversa" só é marcado se vier preenchido explicitamente. "Serviço/Produto" é opcional e multivalorado (aceita SIMUL8, Consultoria, ou os dois separados por ";" ou ",", em qualquer caixa); valor não reconhecido é ignorado (sem bloquear os demais valores/linha).'
            sample="Nome,Empresa,Cargo,Área,Senioridade,LinkedIn,Email,Telefone,Status abordagem,Prioridade,Canal,Canais de conversa,Fonte,Observações,Serviço/Produto\nExemplo Silva,Vale,Gerente de Planejamento,Planejamento,Gerência,https://linkedin.com/in/exemplo,,,Não abordado,Alta,LinkedIn,LinkedIn,LinkedIn,,SIMUL8; Consultoria"
            sampleName="modelo_contatos.csv"
            onFile={analisarContatos}
            result={results.contatos}
          />
          {previewContatos && (
            <PreviewImportacao
              titulo="Prévia da importação de contatos"
              itens={[
                { label: "Novos (serão importados)", qtd: previewContatos.resultados.filter((r) => r.acao === "novo").length, tone: "success" },
                { label: "Já existentes (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "existente").length },
                { label: "Empresas novas", qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "new").length, tone: "success" },
                { label: "Empresas existentes", qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "existing").length },
                { label: "Empresas ambíguas", qtd: previewContatos.resolucoesEmpresa.filter((r) => r.status === "ambiguous").length, tone: "warning" },
                { label: "Ambíguos (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "ambiguo").length, tone: "warning" },
                { label: "Em conflito de empresa (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "conflito").length, tone: "danger" },
                { label: "Inválidos (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "invalido").length, tone: "warning" },
              ]}
              empresasNovas={previewContatos.resolucoesEmpresa
                .filter((r) => r.status === "new")
                .map((r) => ({
                  nome: r.nomeExibicao,
                  quantidade: previewContatos.linhas.filter((l) => l.empresaNovaPendente?.chave === r.chave).length,
                }))}
              amostraProblemas={previewContatos.resultados.filter((r) => r.acao === "ambiguo" || r.acao === "invalido" || r.acao === "conflito").slice(0, 8).map((r) => `Linha ${r.linha} (${r.nome || "—"}): ${r.motivo ?? r.acao}`)}
              avisoExtra={results.contatosAvisos}
              podeConfirmar={previewContatos.resultados.some((r) => r.acao === "novo")}
              importando={importando}
              onConfirmar={confirmarImportarContatos}
              onCancelar={() => setPreviewContatos(null)}
            />
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-3">
          <ImportCard
            title="Importar empresas"
            columns="Nome, País, UF, Segmento, Porte, Status, Prioridade, Website, LinkedIn"
            note='Nomes já cadastrados (mesmo nome normalizado) são ignorados, não duplicados. Ao selecionar o arquivo, um resumo aparece para revisão antes de gravar. "Segmento" reconhece variações sem acento/caixa dos valores oficiais (ex.: "Industria Farmaceutica" vira "Indústria Farmacêutica").'
            sample="Nome,País,UF,Segmento,Porte,Status,Prioridade,Website,LinkedIn\nExemplo Farmacêutica,Brasil,SP,Indústria Farmacêutica,Grande,Não iniciada,Alta,https://exemplo.com,https://linkedin.com/company/exemplo"
            sampleName="modelo_empresas.csv"
            onFile={analisarEmpresas}
            result={results.empresas}
          />
          {previewEmpresas && (
            <PreviewImportacao
              titulo="Prévia da importação de empresas"
              itens={[
                { label: "Novas (serão importadas)", qtd: previewEmpresas.resultados.filter((r) => r.acao === "nova").length, tone: "success" },
                { label: "Já existentes (ignoradas)", qtd: previewEmpresas.resultados.filter((r) => r.acao === "existente").length },
                { label: "Inválidas/ambíguas (ignoradas)", qtd: previewEmpresas.resultados.filter((r) => r.acao === "invalida" || r.acao === "ambigua").length, tone: "warning" },
              ]}
              amostraProblemas={previewEmpresas.resultados.filter((r) => r.acao === "invalida" || r.acao === "ambigua").slice(0, 8).map((r) => `Linha ${r.linha} (${r.nome || "—"}): ${r.acao}`)}
              podeConfirmar={previewEmpresas.resultados.some((r) => r.acao === "nova")}
              importando={importando}
              onConfirmar={confirmarImportarEmpresas}
              onCancelar={() => setPreviewEmpresas(null)}
            />
          )}
        </div>
        <ImportCard
          title="Importar tarefas"
          columns="Título, Tipo, Empresa, Contato, Vencimento, Prioridade, Status, Observações"
          note="Empresa e Contato são vinculados pelo nome, se existirem cadastrados."
          sample="Título,Tipo,Empresa,Contato,Vencimento,Prioridade,Status,Observações\nFazer follow-up,Fazer follow-up,Vale,Exemplo Silva,2026-08-01,Alta,Aberta,"
          sampleName="modelo_tarefas.csv"
          onFile={importTarefas}
          result={results.tarefas}
        />
        <ImportCard
          title="Importar oportunidades"
          columns="Nome, Empresa, Contato, Etapa, Valor estimado, Probabilidade %, Abertura, Previsão fechamento, Próxima ação, Observações"
          note="Empresa e Contato são vinculados pelo nome, se existirem cadastrados."
          sample="Nome,Empresa,Contato,Etapa,Valor estimado,Probabilidade %,Abertura,Previsão fechamento,Próxima ação,Observações\nProjeto SIMUL8 Vale,Vale,Exemplo Silva,Interesse confirmado,150000,20,2026-08-01,,,"
          sampleName="modelo_oportunidades.csv"
          onFile={importOportunidades}
          result={results.oportunidades}
        />
      </div>
    </PageShell>
  );
}

function ImportCard({
  title, columns, note, sample, sampleName, onFile, result,
}: {
  title: string;
  columns: string;
  note: string;
  sample: string;
  sampleName: string;
  onFile: (file: File) => void;
  result?: string;
}) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="text-xs text-muted-foreground">
          Colunas esperadas: <code>{columns}</code>. {note}
        </div>
        <div>
          <Label>Arquivo CSV</Label>
          <Input type="file" accept=".csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
        </div>
        {result && <div className="text-sm text-muted-foreground">{result}</div>}
        <div className="pt-1">
          <Button variant="outline" size="sm" onClick={() => downloadCSV(sampleName, sample)}>
            <Download className="h-4 w-4 mr-2" />Baixar modelo CSV
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

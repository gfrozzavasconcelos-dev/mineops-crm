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
import { classificarAreaContatoDetalhado, classificarSenioridadeContato, normalizarCanaisConversa } from "@/lib/crm/classify";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "@/lib/crm/situacao";
import { normalizarEtapaOportunidade } from "@/lib/crm/oportunidades";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import type { Database } from "@/integrations/supabase/types";

type TableName = keyof Database["public"]["Tables"];
import {
  analisarContatosParaImportar, analisarEmpresasParaImportar,
  type ResultadoAnaliseContato, type ResultadoAnaliseEmpresa,
} from "@/lib/crm/dedupe";

export const Route = createFileRoute("/importar")({ component: ImportPage });

const TAMANHO_LOTE_IMPORTACAO = 200;

/**
 * Grava em lotes (em vez de 1 INSERT por linha) — um CSV de milhares de linhas
 * levava minutos e travava a UI (auditoria de publicação). Se um lote falhar
 * (ex.: 1 linha com dado inválido no meio de 200 válidas), refaz SÓ esse lote
 * linha a linha para não perder as válidas e manter a contagem ok/fail exata.
 */
async function inserirEmLotes(tabela: TableName, payloads: Record<string, unknown>[]): Promise<{ ok: number; fail: number }> {
  let ok = 0;
  let fail = 0;
  for (let i = 0; i < payloads.length; i += TAMANHO_LOTE_IMPORTACAO) {
    const lote = payloads.slice(i, i + TAMANHO_LOTE_IMPORTACAO);
    const { error } = await supabase.from(tabela).insert(lote as never);
    if (!error) {
      ok += lote.length;
      continue;
    }
    for (const item of lote) {
      const { error: erroLinha } = await supabase.from(tabela).insert(item as never);
      if (erroLinha) fail++; else ok++;
    }
  }
  return { ok, fail };
}

type LinhaContatoPreparada = {
  linha: number;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresaId: string | null;
  payload: Record<string, unknown> | null;
  motivoInvalido?: string;
};
type PreviewContatos = {
  linhas: LinhaContatoPreparada[];
  resultados: ResultadoAnaliseContato[];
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
  const {
    data: empresas = [], isLoading: empresasLoading, isError: empresasError,
  } = useQuery({
    queryKey: ["importar", "empresas"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("empresas", "*");
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  const {
    data: contatos = [], isLoading: contatosLoading, isError: contatosError,
  } = useQuery({
    queryKey: ["importar", "contatos"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("contatos", "*");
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
        Nome: e.nome, País: e.pais, UF: e.estado, Segmento: e.segmento, Commodity: e.commodity,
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
    let fallbackArea = 0, senioridadeInferida = 0, statusNaoReconhecido = 0;
    const linhas: LinhaContatoPreparada[] = rows.map((r, idx) => {
      const linha = idx + 2;
      const nome = (r["Nome"] ?? r["nome"] ?? "").trim();
      const empresaNome = (r["Empresa"] ?? r["empresa"] ?? "").toLowerCase().trim();
      const empresaId = empresaNome ? empresaIdByName[empresaNome] ?? null : null;
      const linkedin = r["LinkedIn"] ?? r["linkedin"] ?? null;
      const email = r["Email"] ?? r["email"] ?? null;
      if (!nome) return { linha, nome, linkedin, email, empresaId, payload: null, motivoInvalido: "Nome vazio" };
      if (!empresaId) return { linha, nome, linkedin, email, empresaId, payload: null, motivoInvalido: `Empresa "${r["Empresa"] ?? r["empresa"] ?? "—"}" não encontrada` };

      const cargo = r["Cargo"] ?? r["cargo"] ?? "—";
      const areaOriginal = r["Área"] ?? r["Area"] ?? r["area"] ?? null;
      const senioridadeCsv = (r["Senioridade"] ?? "").trim() || null;
      const { area, fallback } = classificarAreaContatoDetalhado({ cargo, areaOriginal, senioridade: senioridadeCsv });
      if (fallback) fallbackArea++;
      const senioridade = senioridadeCsv ?? classificarSenioridadeContato({ cargo, areaOriginal });
      if (!senioridadeCsv) senioridadeInferida++;
      const statusRaw = r["Status abordagem"] ?? r["Status"] ?? r["status"] ?? "";
      const status = normalizarStatusAbordagem(statusRaw);
      if (statusRaw.trim() && !isStatusAbordagemReconhecido(statusRaw)) statusNaoReconhecido++;
      const canaisConversaRaw = r["Canais de conversa"] ?? r["Canais"] ?? r["canais_conversa"] ?? "";
      const canais_conversa = normalizarCanaisConversa(canaisConversaRaw);
      const payload = {
        nome, cargo, empresa_id: empresaId, area, senioridade,
        linkedin, email, telefone: r["Telefone"] ?? null,
        status, prioridade: r["Prioridade"] ?? "Média",
        canal_principal: r["Canal"] ?? null, fonte: r["Fonte"] ?? "LinkedIn",
        canais_conversa,
      };
      return { linha, nome, linkedin, email, empresaId, payload };
    });

    const resultados = analisarContatosParaImportar(
      linhas.filter((l) => l.payload).map((l) => ({ linha: l.linha, nome: l.nome, linkedin: l.linkedin, email: l.email, empresaId: l.empresaId })),
      contatos as Array<{ id: string; nome: string; linkedin: string | null; email: string | null; empresa_id: string | null }>,
    );
    // Linhas inválidas antes mesmo do dedup (nome vazio, empresa não encontrada) entram no resumo também.
    const invalidas: ResultadoAnaliseContato[] = linhas
      .filter((l) => !l.payload)
      .map((l) => ({ linha: l.linha, nome: l.nome, acao: "invalido", motivo: l.motivoInvalido }));

    setPreviewContatos({ linhas, resultados: [...resultados, ...invalidas].sort((a, b) => a.linha - b.linha) });
    setResults((prev) => ({
      ...prev,
      contatosAvisos: (fallbackArea > 0 ? `${fallbackArea} contato(s) sem indício claro de área no cargo — cairiam em "Outro" (revisar manualmente). ` : "")
        + (senioridadeInferida > 0 ? `${senioridadeInferida} contato(s) com senioridade classificada automaticamente a partir do cargo. ` : "")
        + (statusNaoReconhecido > 0 ? `${statusNaoReconhecido} contato(s) com status desconhecido — cairiam em "Não abordado" (revisar manualmente).` : ""),
    }));
  }

  /** Etapa 2: grava só as linhas marcadas como "novo" no preview — existentes/ambíguos/inválidos nunca são gravados. */
  async function confirmarImportarContatos() {
    if (!previewContatos) return;
    setImportando(true);
    const novos = previewContatos.resultados.filter((r) => r.acao === "novo");
    const porLinha = new Map(previewContatos.linhas.map((l) => [l.linha, l]));
    const payloads = novos
      .map((r) => porLinha.get(r.linha)?.payload)
      .filter((p): p is Record<string, unknown> => !!p);
    const { ok, fail } = await inserirEmLotes("contatos", payloads);
    setImportando(false);
    setResults((prev) => ({
      ...prev,
      contatos: `${ok} importados, ${fail} falharam ao gravar, `
        + `${previewContatos.resultados.filter((r) => r.acao === "existente").length} já existiam (ignorados), `
        + `${previewContatos.resultados.filter((r) => r.acao === "ambiguo").length} ambíguos (ignorados), `
        + `${previewContatos.resultados.filter((r) => r.acao === "invalido").length} inválidos (ignorados).`,
    }));
    setPreviewContatos(null);
    qc.invalidateQueries({ queryKey: ["contatos"] });
    qc.invalidateQueries({ queryKey: ["contatos-dedicado"] });
    qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
    qc.invalidateQueries({ queryKey: ["atividades"] });
    // Cache local desta página (empMap/contMap/exportação) — sem isso, exportar
    // contatos ou importar tarefas/oportunidades logo depois ainda veria a lista
    // de antes do import, até o staleTime de 30s expirar.
    qc.invalidateQueries({ queryKey: ["importar", "contatos"] });
    toast.success(`${ok} contatos importados`);
  }

  /** Etapa 1 (análise/preview): classifica cada linha por nome normalizado, sem gravar nada. */
  async function analisarEmpresas(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    const linhas = rows.map((r, idx) => {
      const nome = (r["Nome"] ?? r["nome"] ?? "").trim();
      return {
        linha: idx + 2,
        nome,
        payload: {
          nome,
          pais: r["País"] ?? r["Pais"] ?? r["pais"] ?? null,
          estado: r["UF"] ?? r["Estado"] ?? r["estado"] ?? null,
          segmento: r["Segmento"] ?? null,
          commodity: r["Commodity"] ?? null,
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
            columns="Nome, Empresa, Cargo, Área, Senioridade, LinkedIn, Email, Telefone, Status abordagem, Prioridade, Canal, Canais de conversa, Fonte"
            note='A empresa precisa existir cadastrada (pelo nome). Ao selecionar o arquivo, um resumo aparece para revisão — nada é gravado até confirmar. Status é normalizado automaticamente para os 8 status oficiais; "Canais de conversa" só é marcado se vier preenchido explicitamente.'
            sample="Nome,Empresa,Cargo,Área,Senioridade,LinkedIn,Email,Telefone,Status abordagem,Prioridade,Canal,Canais de conversa,Fonte\nExemplo Silva,Vale,Gerente de Planejamento,Planejamento,Gerência,https://linkedin.com/in/exemplo,,,Não abordado,Alta,LinkedIn,LinkedIn,LinkedIn"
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
                { label: "Ambíguos (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "ambiguo").length, tone: "warning" },
                { label: "Inválidos (ignorados)", qtd: previewContatos.resultados.filter((r) => r.acao === "invalido").length, tone: "warning" },
              ]}
              amostraProblemas={previewContatos.resultados.filter((r) => r.acao === "ambiguo" || r.acao === "invalido").slice(0, 8).map((r) => `Linha ${r.linha} (${r.nome || "—"}): ${r.motivo ?? r.acao}`)}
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
            columns="Nome, País, UF, Segmento, Commodity, Porte, Status, Prioridade, Website, LinkedIn"
            note="Nomes já cadastrados (mesmo nome normalizado) são ignorados, não duplicados. Ao selecionar o arquivo, um resumo aparece para revisão antes de gravar."
            sample="Nome,País,UF,Segmento,Commodity,Porte,Status,Prioridade,Website,LinkedIn\nExemplo Mineração,Brasil,MG,Mineração,Minério de ferro,Grande,Não iniciada,Alta,https://exemplo.com,https://linkedin.com/company/exemplo"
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

/**
 * Resumo de dry-run antes de importar contatos/empresas (auditoria F-04) — nada é
 * gravado até o usuário clicar em "Confirmar importação". Linhas ambíguas/inválidas
 * nunca são importadas automaticamente, mesmo depois da confirmação.
 */
function PreviewImportacao({
  titulo, itens, amostraProblemas, avisoExtra, podeConfirmar, importando, onConfirmar, onCancelar,
}: {
  titulo: string;
  itens: { label: string; qtd: number; tone?: "success" | "warning" }[];
  amostraProblemas: string[];
  avisoExtra?: string;
  podeConfirmar: boolean;
  importando: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  return (
    <Card className="border-accent/40">
      <CardHeader className="pb-2"><CardTitle className="text-sm">{titulo}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2 text-sm">
          {itens.map((it) => (
            <div key={it.label} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-muted/50">
              <span className="text-muted-foreground text-xs">{it.label}</span>
              <span className={`font-semibold ${it.tone === "success" ? "text-success" : it.tone === "warning" ? "text-warning-foreground" : ""}`}>{it.qtd}</span>
            </div>
          ))}
        </div>
        {avisoExtra && <div className="text-xs text-muted-foreground">{avisoExtra}</div>}
        {amostraProblemas.length > 0 && (
          <div className="text-xs text-muted-foreground space-y-0.5">
            <div className="font-medium">Amostra de linhas não importadas automaticamente:</div>
            {amostraProblemas.map((p, i) => <div key={i}>• {p}</div>)}
          </div>
        )}
        <div className="flex gap-2 pt-1">
          <Button size="sm" onClick={onConfirmar} disabled={!podeConfirmar || importando}>
            {importando ? "Importando…" : "Confirmar importação"}
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancelar} disabled={importando}>Cancelar</Button>
        </div>
      </CardContent>
    </Card>
  );
}

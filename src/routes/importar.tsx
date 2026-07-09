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

export const Route = createFileRoute("/importar")({ component: ImportPage });

function ImportPage() {
  const qc = useQueryClient();
  const [results, setResults] = useState<Record<string, string>>({});

  // Todas as 5 consultas abaixo usam fetchAllRows (paginado em lotes de 1000) em vez
  // de select("*") direto — sem isso, tabelas com mais de 1000 linhas (como contatos,
  // com quase 2900 registros) ficam truncadas pelo limite padrão do PostgREST, e a
  // exportação/importação por nome (empMap/contMap) perde registros silenciosamente.
  const {
    data: empresas = [], isLoading: empresasLoading, isError: empresasError,
  } = useQuery({
    queryKey: ["empresas"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("empresas", "*");
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  const {
    data: contatos = [], isLoading: contatosLoading, isError: contatosError,
  } = useQuery({
    queryKey: ["contatos"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("contatos", "*");
      return rows.sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"));
    },
  });
  const {
    data: interacoes = [], isLoading: interacoesLoading, isError: interacoesError,
  } = useQuery({
    queryKey: ["interacoes"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("interacoes", "*");
      return rows.sort((a, b) => String(b.data).localeCompare(String(a.data)));
    },
  });
  const {
    data: tarefas = [], isLoading: tarefasLoading, isError: tarefasError,
  } = useQuery({
    queryKey: ["tarefas"],
    queryFn: async () => {
      const rows = await fetchAllRows<Record<string, unknown>>("tarefas", "*");
      return rows.sort((a, b) => String(a.data_vencimento ?? "9999").localeCompare(String(b.data_vencimento ?? "9999")));
    },
  });
  const {
    data: oportunidades = [], isLoading: oportunidadesLoading, isError: oportunidadesError,
  } = useQuery({
    queryKey: ["oportunidades"],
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
  function exportInteracoes() {
    tentarExportar({
      entidade: "interações", loading: interacoesLoading, error: interacoesError, rows: interacoes,
      nomeArquivo: `interacoes_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (interacoes as Record<string, unknown>[]).map((i) => ({
        Data: i.data, Contato: contMap[i.contato_id as string] ?? "", Empresa: empMap[i.empresa_id as string] ?? "",
        Canal: i.canal, Tipo: i.tipo, Resumo: i.resumo, Resultado: i.resultado,
        "Próxima ação": i.proxima_acao, "Próx. follow-up": i.proximo_followup,
      })),
    });
  }
  function exportTarefas() {
    tentarExportar({
      entidade: "tarefas", loading: tarefasLoading, error: tarefasError, rows: tarefas,
      nomeArquivo: `tarefas_${new Date().toISOString().slice(0,10)}.csv`,
      linhas: () => (tarefas as Record<string, unknown>[]).map((t) => ({
        Título: t.titulo, Tipo: t.tipo, Contato: contMap[t.contato_id as string] ?? "",
        Empresa: empMap[t.empresa_id as string] ?? "", Vencimento: t.data_vencimento,
        Prioridade: t.prioridade, Status: t.status, Observações: t.observacoes,
      })),
    });
  }
  function exportOportunidades() {
    tentarExportar({
      entidade: "oportunidades", loading: oportunidadesLoading, error: oportunidadesError, rows: oportunidades,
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

  async function importContatos(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let ok = 0, fail = 0, fallbackArea = 0, senioridadeInferida = 0, statusNaoReconhecido = 0;
    for (const r of rows) {
      const empresaNome = (r["Empresa"] ?? r["empresa"] ?? "").toLowerCase().trim();
      const empresa_id = empresaIdByName[empresaNome];
      if (!empresa_id) { fail++; continue; }
      const cargo = r["Cargo"] ?? r["cargo"] ?? "—";
      const areaOriginal = r["Área"] ?? r["Area"] ?? r["area"] ?? null;
      const senioridadeCsv = (r["Senioridade"] ?? "").trim() || null;
      const { area, fallback } = classificarAreaContatoDetalhado({ cargo, areaOriginal, senioridade: senioridadeCsv });
      if (fallback) fallbackArea++;
      // Preserva a senioridade vinda do CSV se preenchida; só classifica automaticamente quando vazia.
      const senioridade = senioridadeCsv ?? classificarSenioridadeContato({ cargo, areaOriginal });
      if (!senioridadeCsv) senioridadeInferida++;
      // Status sempre normalizado para os 8 status oficiais (ver situacao.ts) — nunca
      // grava um valor antigo/desconhecido cru no banco.
      const statusRaw = r["Status abordagem"] ?? r["Status"] ?? r["status"] ?? "";
      const status = normalizarStatusAbordagem(statusRaw);
      if (statusRaw.trim() && !isStatusAbordagemReconhecido(statusRaw)) statusNaoReconhecido++;
      // Canal só é marcado quando o CSV traz uma coluna explícita para isso — nunca
      // inferido a partir de LinkedIn/telefone/e-mail cadastrados (ver ESCOPO 10).
      const canaisConversaRaw = r["Canais de conversa"] ?? r["Canais"] ?? r["canais_conversa"] ?? "";
      const canais_conversa = normalizarCanaisConversa(canaisConversaRaw);
      const payload = {
        nome: r["Nome"] ?? r["nome"], cargo,
        empresa_id, area,
        senioridade, linkedin: r["LinkedIn"] ?? r["linkedin"] ?? null,
        email: r["Email"] ?? r["email"] ?? null, telefone: r["Telefone"] ?? null,
        status, prioridade: r["Prioridade"] ?? "Média",
        canal_principal: r["Canal"] ?? null, fonte: r["Fonte"] ?? "LinkedIn",
        canais_conversa,
      };
      if (!payload.nome) { fail++; continue; }
      const { error } = await supabase.from("contatos").insert(payload as never);
      if (error) fail++; else ok++;
    }
    setResults((prev) => ({
      ...prev,
      contatos: `${ok} importados, ${fail} falharam (empresa não encontrada ou duplicado).`
        + (fallbackArea > 0 ? ` ${fallbackArea} contato(s) sem indício claro de área — classificado(s) como "Operações" (revisar manualmente).` : "")
        + (senioridadeInferida > 0 ? ` ${senioridadeInferida} contato(s) com senioridade classificada automaticamente a partir do cargo.` : "")
        + (statusNaoReconhecido > 0 ? ` ${statusNaoReconhecido} contato(s) com status desconhecido — classificado(s) como "Não abordado" (revisar manualmente).` : ""),
    }));
    qc.invalidateQueries({ queryKey: ["contatos"] });
    toast.success(`${ok} contatos importados`);
  }

  async function importEmpresas(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let ok = 0, fail = 0;
    for (const r of rows) {
      const nome = r["Nome"] ?? r["nome"];
      if (!nome?.trim()) { fail++; continue; }
      const payload = {
        nome: nome.trim(),
        pais: r["País"] ?? r["Pais"] ?? r["pais"] ?? null,
        estado: r["UF"] ?? r["Estado"] ?? r["estado"] ?? null,
        segmento: r["Segmento"] ?? null,
        commodity: r["Commodity"] ?? null,
        porte: r["Porte"] ?? null,
        status: r["Status"] ?? "Não iniciada",
        prioridade: r["Prioridade"] ?? "Média",
        website: r["Website"] ?? null,
        linkedin: r["LinkedIn"] ?? r["linkedin"] ?? null,
      };
      const { error } = await supabase.from("empresas").insert(payload as never);
      if (error) fail++; else ok++;
    }
    setResults((prev) => ({ ...prev, empresas: `${ok} importadas, ${fail} falharam (nome ausente ou duplicado).` }));
    qc.invalidateQueries({ queryKey: ["empresas"] });
    toast.success(`${ok} empresas importadas`);
  }

  async function importTarefas(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let ok = 0, fail = 0;
    for (const r of rows) {
      const titulo = r["Título"] ?? r["Titulo"] ?? r["titulo"];
      if (!titulo?.trim()) { fail++; continue; }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      const payload = {
        titulo: titulo.trim(),
        tipo: r["Tipo"] ?? null,
        empresa_id: empresaNome ? empresaIdByName[empresaNome] ?? null : null,
        contato_id: contatoNome ? contatoIdByName[contatoNome] ?? null : null,
        data_vencimento: r["Vencimento"] ?? null,
        prioridade: r["Prioridade"] ?? "Média",
        status: r["Status"] ?? "Aberta",
        observacoes: r["Observações"] ?? r["Observacoes"] ?? null,
      };
      const { error } = await supabase.from("tarefas").insert(payload as never);
      if (error) fail++; else ok++;
    }
    setResults((prev) => ({ ...prev, tarefas: `${ok} importadas, ${fail} falharam.` }));
    qc.invalidateQueries({ queryKey: ["tarefas"] });
    toast.success(`${ok} tarefas importadas`);
  }

  async function importOportunidades(file: File) {
    const text = await file.text();
    const rows = parseCSV(text);
    let ok = 0, fail = 0;
    for (const r of rows) {
      const nome = r["Nome"] ?? r["nome"];
      if (!nome?.trim()) { fail++; continue; }
      const empresaNome = (r["Empresa"] ?? "").toLowerCase().trim();
      const contatoNome = (r["Contato"] ?? "").toLowerCase().trim();
      const payload = {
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
      };
      const { error } = await supabase.from("oportunidades").insert(payload as never);
      if (error) fail++; else ok++;
    }
    setResults((prev) => ({ ...prev, oportunidades: `${ok} importadas, ${fail} falharam.` }));
    qc.invalidateQueries({ queryKey: ["oportunidades"] });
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
        <ImportCard
          title="Importar contatos"
          columns="Nome, Empresa, Cargo, Área, Senioridade, LinkedIn, Email, Telefone, Status abordagem, Prioridade, Canal, Canais de conversa, Fonte"
          note='A empresa precisa existir cadastrada (pelo nome). Status é normalizado automaticamente para os 8 status oficiais; "Canais de conversa" só é marcado se vier preenchido explicitamente (não é inferido a partir do LinkedIn).'
          sample="Nome,Empresa,Cargo,Área,Senioridade,LinkedIn,Email,Telefone,Status abordagem,Prioridade,Canal,Canais de conversa,Fonte\nExemplo Silva,Vale,Gerente de Planejamento,Planejamento,Gerência,https://linkedin.com/in/exemplo,,,Não abordado,Alta,LinkedIn,LinkedIn,LinkedIn"
          sampleName="modelo_contatos.csv"
          onFile={importContatos}
          result={results.contatos}
        />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ImportCard
          title="Importar empresas"
          columns="Nome, País, UF, Segmento, Commodity, Porte, Status, Prioridade, Website, LinkedIn"
          note="Nomes duplicados são rejeitados."
          sample="Nome,País,UF,Segmento,Commodity,Porte,Status,Prioridade,Website,LinkedIn\nExemplo Mineração,Brasil,MG,Mineração,Minério de ferro,Grande,Não iniciada,Alta,https://exemplo.com,https://linkedin.com/company/exemplo"
          sampleName="modelo_empresas.csv"
          onFile={importEmpresas}
          result={results.empresas}
        />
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

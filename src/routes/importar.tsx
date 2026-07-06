import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Download, Upload, Copy } from "lucide-react";
import { toCSV, downloadCSV, parseCSV } from "@/lib/crm/csv";

export const Route = createFileRoute("/importar")({ component: ImportPage });

function ImportPage() {
  const qc = useQueryClient();
  const [importResult, setImportResult] = useState<string>("");

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: async () => (await supabase.from("empresas").select("*").order("nome")).data ?? [],
  });
  const { data: contatos = [] } = useQuery({
    queryKey: ["contatos"],
    queryFn: async () => (await supabase.from("contatos").select("*").order("nome")).data ?? [],
  });

  function exportEmpresas() {
    const rows = (empresas as Record<string, unknown>[]).map((e) => ({
      Nome: e.nome, País: e.pais, UF: e.estado, Segmento: e.segmento, Commodity: e.commodity,
      Porte: e.porte, Status: e.status, Prioridade: e.prioridade, Website: e.website, LinkedIn: e.linkedin,
    }));
    downloadCSV(`empresas_${new Date().toISOString().slice(0,10)}.csv`, toCSV(rows));
  }
  function exportContatos() {
    const empMap = Object.fromEntries((empresas as Array<{id:string;nome:string}>).map((e) => [e.id, e.nome]));
    const rows = (contatos as Record<string, unknown>[]).map((c) => ({
      Nome: c.nome, Empresa: empMap[c.empresa_id as string] ?? "", Cargo: c.cargo, Área: c.area,
      Senioridade: c.senioridade, LinkedIn: c.linkedin, Email: c.email, Telefone: c.telefone,
      Status: c.status, Prioridade: c.prioridade, Canal: c.canal_principal, Fonte: c.fonte,
      "Próx. follow-up": c.proximo_followup,
    }));
    downloadCSV(`contatos_${new Date().toISOString().slice(0,10)}.csv`, toCSV(rows));
  }

  function copyPorEmpresa() {
    const empMap = Object.fromEntries((empresas as Array<{id:string;nome:string}>).map((e) => [e.id, e.nome]));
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
    const empMap = Object.fromEntries((empresas as Array<{id:string;nome:string}>).map((e) => [e.nome.toLowerCase().trim(), e.id]));
    let ok = 0, fail = 0;
    for (const r of rows) {
      const empresaNome = (r["Empresa"] ?? r["empresa"] ?? "").toLowerCase().trim();
      const empresa_id = empMap[empresaNome];
      if (!empresa_id) { fail++; continue; }
      const payload = {
        nome: r["Nome"] ?? r["nome"], cargo: r["Cargo"] ?? r["cargo"] ?? "—",
        empresa_id, area: r["Área"] ?? r["Area"] ?? r["area"] ?? null,
        senioridade: r["Senioridade"] ?? null, linkedin: r["LinkedIn"] ?? r["linkedin"] ?? null,
        email: r["Email"] ?? r["email"] ?? null, telefone: r["Telefone"] ?? null,
        status: r["Status"] ?? "Não abordado", prioridade: r["Prioridade"] ?? "Média",
        canal_principal: r["Canal"] ?? null, fonte: r["Fonte"] ?? "LinkedIn",
      };
      if (!payload.nome) { fail++; continue; }
      const { error } = await supabase.from("contatos").insert(payload as never);
      if (error) fail++; else ok++;
    }
    setImportResult(`${ok} importados, ${fail} falharam (empresa não encontrada ou duplicado).`);
    qc.invalidateQueries({ queryKey: ["contatos"] });
    toast.success(`${ok} contatos importados`);
  }

  return (
    <PageShell>
      <PageHeader title="Importar / Exportar" description="CSV, cópia rápida e reaproveitamento entre planilhas." />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Exportar</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Button variant="outline" className="w-full justify-start" onClick={exportEmpresas}><Download className="h-4 w-4 mr-2" /> Exportar empresas (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={exportContatos}><Download className="h-4 w-4 mr-2" /> Exportar contatos (CSV)</Button>
            <Button variant="outline" className="w-full justify-start" onClick={copyPorEmpresa}><Copy className="h-4 w-4 mr-2" /> Copiar contatos agrupados por empresa</Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Importar contatos</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="text-xs text-muted-foreground">
              Colunas esperadas: <code>Nome, Empresa, Cargo, Área, Senioridade, LinkedIn, Email, Telefone, Status, Prioridade, Canal, Fonte</code>.
              A empresa precisa existir cadastrada (pelo nome).
            </div>
            <div>
              <Label>Arquivo CSV</Label>
              <Input type="file" accept=".csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) importContatos(f); }} />
            </div>
            {importResult && <div className="text-sm text-muted-foreground">{importResult}</div>}
            <div className="pt-2">
              <Button variant="outline" size="sm" onClick={() => {
                downloadCSV("modelo_contatos.csv", "Nome,Empresa,Cargo,Área,Senioridade,LinkedIn,Email,Telefone,Status,Prioridade,Canal,Fonte\nExemplo Silva,Vale,Gerente de Planejamento,Planejamento,Gerência,https://linkedin.com/in/exemplo,,,,Não abordado,Alta,LinkedIn,LinkedIn");
              }}><Download className="h-4 w-4 mr-2" />Baixar modelo CSV</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

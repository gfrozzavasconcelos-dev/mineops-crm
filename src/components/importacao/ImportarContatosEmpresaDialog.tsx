import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Download } from "lucide-react";
import { downloadCSV, parseCSV, validarTamanhoArquivoCSV, validarLinhasCSV } from "@/lib/crm/csv";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { prepararLinhaContatoCSV, type LinhaContatoPreparada } from "@/lib/crm/prepararContatoImportacao";
import { analisarContatosParaImportar, type ResultadoAnaliseContato } from "@/lib/crm/dedupe";
import { inserirEmLotes } from "@/lib/crm/importLotes";
import { protegerPatchServicosProduto } from "@/lib/crm/schemaFlags";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import { PreviewImportacao } from "./PreviewImportacao";

type ContatoExistenteMin = { id: string; nome: string; linkedin: string | null; email: string | null; empresa_id: string | null };

type PreviewContatosEmpresa = {
  linhas: LinhaContatoPreparada[];
  resultados: ResultadoAnaliseContato[];
};

const MODELO_CSV =
  "Nome,Cargo,Área,Senioridade,LinkedIn,Email,Telefone,Canal,Canais de conversa,Fonte,Observações,Serviço/Produto\n"
  + "Exemplo Silva,Gerente de Planejamento,Planejamento,Gerência,https://linkedin.com/in/exemplo,,,LinkedIn,LinkedIn,LinkedIn,,SIMUL8; Consultoria";

/**
 * Importação de contatos direto da página de uma empresa (Seções 12-22 do
 * pacote Serviço/Produto) — reaproveita a MESMA análise/preview/dedup/lotes
 * da importação geral em `/importar` (`prepararLinhaContatoCSV`,
 * `analisarContatosParaImportar`, `inserirEmLotes`, `PreviewImportacao`),
 * nunca uma segunda implementação. A única diferença de regra: o `empresa_id`
 * é sempre o da empresa aberta — a coluna "Empresa" do CSV, se vier, nunca
 * resolve nem substitui o destino (só gera aviso quando diverge).
 */
export function ImportarContatosEmpresaDialog({
  open, onOpenChange, empresaId, empresaNome,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  empresaId: string;
  empresaNome: string;
}) {
  const qc = useQueryClient();
  const [preview, setPreview] = useState<PreviewContatosEmpresa | null>(null);
  const [analisando, setAnalisando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  function fechar() {
    if (importando) return;
    setPreview(null);
    setResultado(null);
    onOpenChange(false);
  }

  async function analisar(file: File) {
    setAnalisando(true);
    setResultado(null);
    try {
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
      const linhas = rows.map((r, idx) =>
        prepararLinhaContatoCSV(r, idx + 2, { empresaFixa: { id: empresaId, nome: empresaNome } }),
      );
      // LinkedIn/e-mail são identidade global da pessoa (podem já estar
      // cadastrados em outra empresa) — busca todos os contatos, não só os
      // desta empresa, para o dedup/conflito da Seção 16-17 funcionar. Select
      // enxuto (5 colunas) + paginado (fetchAllRows) para não truncar acima
      // de 1000 linhas nem pesar na análise.
      const existentes = await fetchAllRows<ContatoExistenteMin>("contatos", "id,nome,linkedin,email,empresa_id");

      const resultados = analisarContatosParaImportar(
        linhas.filter((l) => l.payload).map((l) => ({ linha: l.linha, nome: l.nome, linkedin: l.linkedin, email: l.email, empresaId: l.empresaId })),
        existentes,
      );
      const invalidas: ResultadoAnaliseContato[] = linhas
        .filter((l) => !l.payload)
        .map((l) => ({ linha: l.linha, nome: l.nome, acao: "invalido", motivo: l.motivoInvalido }));

      setPreview({ linhas, resultados: [...resultados, ...invalidas].sort((a, b) => a.linha - b.linha) });
    } catch (e) {
      toast.error(mensagemErroAmigavel(e, "Falha ao ler o arquivo CSV"));
    } finally {
      setAnalisando(false);
    }
  }

  async function confirmar() {
    if (!preview || importando) return;
    setImportando(true);
    try {
      const novos = preview.resultados.filter((r) => r.acao === "novo");
      const porLinha = new Map(preview.linhas.map((l) => [l.linha, l]));
      const payloads = novos
        .map((r) => porLinha.get(r.linha)?.payload)
        .filter((p): p is Record<string, unknown> => !!p)
        .map((p) => protegerPatchServicosProduto(p));
      const { ok, fail } = await inserirEmLotes("contatos", payloads);
      setResultado(
        `${ok} importados, ${fail} falharam ao gravar, `
        + `${preview.resultados.filter((r) => r.acao === "existente").length} já existiam (ignorados), `
        + `${preview.resultados.filter((r) => r.acao === "ambiguo").length} ambíguos (ignorados), `
        + `${preview.resultados.filter((r) => r.acao === "conflito").length} em conflito — LinkedIn já cadastrado em outra empresa (ignorados), `
        + `${preview.resultados.filter((r) => r.acao === "invalido").length} inválidos (ignorados).`,
      );
      setPreview(null);
      // Uma única invalidação por cache ao final — nunca por linha. Mesmo
      // conjunto usado por contatos/index.tsx/importar.tsx (fonte única).
      qc.invalidateQueries({ queryKey: ["contatos-por-empresa", empresaId] });
      invalidarCacheContatos(qc);
      qc.invalidateQueries({ queryKey: ["importar", "contatos"] });
      toast.success(`${ok} contato${ok === 1 ? "" : "s"} importado${ok === 1 ? "" : "s"} para ${empresaNome}`);
    } catch (e) {
      // Sem isso, uma falha aqui (rede/RLS) deixava o botão preso em
      // "Importando…" para sempre, sem nenhum aviso ao usuário (achado desta
      // auditoria) — mesmo cuidado que `analisar()` já tinha acima.
      toast.error(mensagemErroAmigavel(e, "Falha ao importar os contatos"));
    } finally {
      setImportando(false);
    }
  }

  const avisosDivergencia = preview
    ? preview.linhas.filter((l) => l.avisoEmpresaDivergente).map((l) => `Linha ${l.linha}: ${l.avisoEmpresaDivergente}`)
    : [];

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Importar contatos para {empresaNome}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Todos os contatos deste arquivo serão vinculados automaticamente a esta empresa.
            Colunas esperadas: Nome, Cargo, Área, Senioridade, LinkedIn, Email, Telefone, Canal,
            Canais de conversa, Fonte, Observações, Serviço/Produto (aceita SIMUL8, Consultoria, ou
            os dois separados por ";"). Uma coluna "Empresa" não é necessária — se vier no arquivo,
            é ignorada (o destino é sempre {empresaNome}).
          </p>
          {!preview && (
            <>
              <div>
                <Label htmlFor="import-empresa-arquivo">Arquivo CSV</Label>
                <Input
                  id="import-empresa-arquivo"
                  type="file"
                  accept=".csv"
                  disabled={analisando}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) analisar(f); e.target.value = ""; }}
                />
              </div>
              <Button variant="outline" size="sm" onClick={() => downloadCSV("modelo_contatos_empresa.csv", MODELO_CSV)}>
                <Download className="h-4 w-4 mr-2" />Baixar modelo CSV
              </Button>
              {analisando && <div className="text-sm text-muted-foreground">Analisando arquivo…</div>}
            </>
          )}
          {resultado && <div className="text-sm text-muted-foreground">{resultado}</div>}
          {preview && (
            <PreviewImportacao
              titulo={`Prévia da importação de contatos`}
              bannerEmpresaDestino={`Empresa de destino: ${empresaNome}`}
              itens={[
                { label: "Novos (serão importados)", qtd: preview.resultados.filter((r) => r.acao === "novo").length, tone: "success" },
                { label: "Já existentes (ignorados)", qtd: preview.resultados.filter((r) => r.acao === "existente").length },
                { label: "Ambíguos (ignorados)", qtd: preview.resultados.filter((r) => r.acao === "ambiguo").length, tone: "warning" },
                { label: "Em conflito de empresa (ignorados)", qtd: preview.resultados.filter((r) => r.acao === "conflito").length, tone: "danger" },
                { label: "Inválidos (ignorados)", qtd: preview.resultados.filter((r) => r.acao === "invalido").length, tone: "warning" },
              ]}
              amostraProblemas={[
                ...preview.resultados
                  .filter((r) => r.acao === "ambiguo" || r.acao === "invalido" || r.acao === "conflito")
                  .slice(0, 8)
                  .map((r) => `Linha ${r.linha} (${r.nome || "—"}): ${r.motivo ?? r.acao}`),
                ...avisosDivergencia.slice(0, 8),
              ]}
              podeConfirmar={preview.resultados.some((r) => r.acao === "novo")}
              importando={importando}
              onConfirmar={confirmar}
              onCancelar={() => setPreview(null)}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

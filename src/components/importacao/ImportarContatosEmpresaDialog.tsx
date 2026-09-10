import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Download } from "lucide-react";
import { downloadCSV, parseCSV, validarTamanhoArquivoCSV, validarLinhasCSV } from "@/lib/crm/csv";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { supabase } from "@/integrations/supabase/client";
import {
  prepararLinhaContatoCSV,
  type LinhaContatoPreparada,
} from "@/lib/crm/prepararContatoImportacao";
import { analisarContatosParaImportar, type ResultadoAnaliseContato } from "@/lib/crm/dedupe";
import { inserirEmLotes } from "@/lib/crm/importLotes";
import { protegerPatchServicosProduto } from "@/lib/crm/schemaFlags";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { registrarTransicoesStatusEmLote } from "@/lib/crm/historico";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import {
  resolverResponsavelPorPrimeiroNome,
  RESPONSAVEL_PADRAO_IMPORTACAO_NOME,
} from "@/lib/crm/responsaveis";
import { PreviewImportacao } from "./PreviewImportacao";
import { useResponsaveis } from "@/hooks/useResponsaveis";

type ContatoExistenteMin = {
  id: string;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresa_id: string | null;
};

type PreviewContatosEmpresa = {
  linhas: LinhaContatoPreparada[];
  resultados: ResultadoAnaliseContato[];
};

// Área/Senioridade/Prioridade/Serviço-Produto/Canal/Responsável/Observações
// não fazem parte do modelo — o CRM sempre calcula os dois primeiros a
// partir do Cargo e fixa os demais (Média/SIMUL8/LinkedIn/Guilherme/vazio) na
// importação (mesma régua de /importar, ver prepararLinhaContatoCSV/
// classify.ts). Nunca colunas do CSV.
const MODELO_CSV =
  "Nome,Cargo,LinkedIn\n" + "Exemplo Silva,Gerente de Planejamento,https://linkedin.com/in/exemplo";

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
  open,
  onOpenChange,
  empresaId,
  empresaNome,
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

  // Responsável padrão da importação (regra obrigatória, 2026-08-25) — mesma
  // resolução de src/routes/importar.tsx, nunca uma segunda régua. Desde
  // 2026-09-05 usa o hook compartilhado: antes esta query e a de importar.tsx
  // dividiam a chave ["importar","responsaveis"] com queryFn DIFERENTES
  // (fetchAllRows sem `.order` aqui, `.select().order()` lá) — qual das duas
  // populava o cache dependia de quem montasse primeiro.
  const { data: responsaveis = [] } = useResponsaveis();
  const responsavelImportacao = resolverResponsavelPorPrimeiroNome(
    responsaveis,
    RESPONSAVEL_PADRAO_IMPORTACAO_NOME,
  );

  function fechar() {
    if (importando) return;
    setPreview(null);
    setResultado(null);
    onOpenChange(false);
  }

  async function analisar(file: File) {
    // Regra obrigatória da importação (2026-08-25) — bloqueia antes de ler o
    // arquivo se o responsável "Guilherme" não puder ser resolvido de forma
    // inequívoca (mesma régua de importar.tsx).
    if (!responsavelImportacao) {
      toast.error(
        `Importação bloqueada: não foi possível identificar de forma inequívoca o responsável "${RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" cadastrado em Configurações → Responsáveis.`,
      );
      return;
    }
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
        prepararLinhaContatoCSV(r, idx + 2, {
          empresaFixa: { id: empresaId, nome: empresaNome },
          responsavelIdImportacao: responsavelImportacao.id,
        }),
      );
      // LinkedIn/e-mail são identidade global da pessoa (podem já estar
      // cadastrados em outra empresa) — busca todos os contatos, não só os
      // desta empresa, para o dedup/conflito da Seção 16-17 funcionar. Select
      // enxuto (5 colunas) + paginado (fetchAllRows) para não truncar acima
      // de 1000 linhas nem pesar na análise.
      const existentes = await fetchAllRows<ContatoExistenteMin>(
        "contatos",
        "id,nome,linkedin,email,empresa_id",
      );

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
        existentes,
      );
      const invalidas: ResultadoAnaliseContato[] = linhas
        .filter((l) => !l.payload)
        .map((l) => ({ linha: l.linha, nome: l.nome, acao: "invalido", motivo: l.motivoInvalido }));

      setPreview({
        linhas,
        resultados: [...resultados, ...invalidas].sort((a, b) => a.linha - b.linha),
      });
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
      // `retornarLinhas: true` + gravação de histórico em lote logo abaixo —
      // MESMO par da importação geral (importar.tsx), reaproveitado aqui de
      // propósito (achado real desta auditoria: esta tela criava contatos
      // sem NENHUM evento inicial em historico_transicoes_status,
      // divergindo de /importar). `statusAnterior: null` é o próprio fato: o
      // contato não existia antes desta importação. `origem_alteracao:
      // "importacao"` — mesmo valor de /importar, nunca "pagina_empresa"
      // (reservado a edição manual direta, não a este fluxo).
      const {
        ok,
        fail,
        linhas: contatosCriados,
      } = await inserirEmLotes("contatos", payloads, { retornarLinhas: true });
      await registrarTransicoesStatusEmLote(
        supabase,
        contatosCriados
          .filter((c) => c.id && c.status)
          .map((c) => ({
            contatoId: String(c.id),
            empresaId: (c.empresa_id as string | null) ?? empresaId,
            statusAnterior: null,
            statusNovo: String(c.status),
            origemAlteracao: "importacao" as const,
          })),
      );
      setResultado(
        `${ok} importados, ${fail} falharam ao gravar, ` +
          `${preview.resultados.filter((r) => r.acao === "existente").length} já existiam (ignorados), ` +
          `${preview.resultados.filter((r) => r.acao === "ambiguo").length} ambíguos (ignorados), ` +
          `${preview.resultados.filter((r) => r.acao === "conflito").length} em conflito — LinkedIn já cadastrado em outra empresa (ignorados), ` +
          `${preview.resultados.filter((r) => r.acao === "invalido").length} inválidos (ignorados).`,
      );
      setPreview(null);
      // Uma única invalidação por cache ao final — nunca por linha. Mesmo
      // conjunto usado por contatos/index.tsx/importar.tsx (fonte única).
      invalidarCacheContatos(qc);
      toast.success(
        `${ok} contato${ok === 1 ? "" : "s"} importado${ok === 1 ? "" : "s"} para ${empresaNome}`,
      );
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
    ? preview.linhas
        .filter((l) => l.avisoEmpresaDivergente)
        .map((l) => `Linha ${l.linha}: ${l.avisoEmpresaDivergente}`)
    : [];

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) fechar();
      }}
    >
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar contatos para {empresaNome}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="text-xs text-muted-foreground space-y-1.5">
            <p>Todo contato deste arquivo será vinculado a {empresaNome}.</p>
            <p>
              Colunas esperadas: Nome, Cargo e LinkedIn — Área e Senioridade são identificados
              automaticamente pelo Cargo.
            </p>
            <p>
              Uma coluna "Empresa" no arquivo é ignorada: o destino é sempre {empresaNome}. Todo
              contato importado entra com Prioridade Média, produto de interesse SIMUL8, canal
              LinkedIn e responsável Guilherme — mesmo que o arquivo traga outro valor para essas
              colunas.
            </p>
          </div>
          {!responsavelImportacao && (
            <div className="text-sm rounded-md border border-destructive/40 bg-destructive/10 text-destructive px-3 py-2">
              Importação bloqueada: não foi possível identificar de forma inequívoca o responsável "
              {RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" cadastrado em Configurações → Responsáveis.
            </div>
          )}
          {!preview && (
            <>
              <div>
                <Label htmlFor="import-empresa-arquivo">Arquivo CSV</Label>
                <Input
                  id="import-empresa-arquivo"
                  type="file"
                  accept=".csv"
                  disabled={analisando || !responsavelImportacao}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) analisar(f);
                    e.target.value = "";
                  }}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadCSV("modelo_contatos_empresa.csv", MODELO_CSV)}
              >
                <Download className="h-4 w-4 mr-2" />
                Baixar modelo CSV
              </Button>
              {analisando && (
                <div className="text-sm text-muted-foreground">Analisando arquivo…</div>
              )}
            </>
          )}
          {resultado && <div className="text-sm text-muted-foreground">{resultado}</div>}
          {preview && (
            <PreviewImportacao
              titulo={`Prévia da importação de contatos`}
              bannerEmpresaDestino={`Empresa de destino: ${empresaNome}`}
              itens={[
                {
                  label: "Novos (serão importados)",
                  qtd: preview.resultados.filter((r) => r.acao === "novo").length,
                  tone: "success",
                },
                {
                  label: "Já existentes (ignorados)",
                  qtd: preview.resultados.filter((r) => r.acao === "existente").length,
                },
                {
                  label: "Ambíguos (ignorados)",
                  qtd: preview.resultados.filter((r) => r.acao === "ambiguo").length,
                  tone: "warning",
                },
                {
                  label: "Em conflito de empresa (ignorados)",
                  qtd: preview.resultados.filter((r) => r.acao === "conflito").length,
                  tone: "danger",
                },
                {
                  label: "Inválidos (ignorados)",
                  qtd: preview.resultados.filter((r) => r.acao === "invalido").length,
                  tone: "warning",
                },
              ]}
              amostraProblemas={[
                ...preview.resultados
                  .filter(
                    (r) => r.acao === "ambiguo" || r.acao === "invalido" || r.acao === "conflito",
                  )
                  .slice(0, 8)
                  .map((r) => `Linha ${r.linha} (${r.nome || "—"}): ${r.motivo ?? r.acao}`),
                ...avisosDivergencia.slice(0, 8),
              ]}
              avisoExtra="Todos os contatos acima entram com Prioridade Média, produto de interesse SIMUL8, canal LinkedIn e responsável Guilherme."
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

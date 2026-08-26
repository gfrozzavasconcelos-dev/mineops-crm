import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

/** Uma linha da seção "Revisar antes de importar" (Seção 3 do pedido de 2026-08-12). */
export type ItemRevisaoImportacao = {
  linha: number;
  nome: string;
  cargo: string;
  empresa?: string;
  /** Motivo resumido pelo qual esta linha foi enviada para revisão — nunca um bloqueio, só um sinal para decisão humana. */
  motivo: string;
};

/** Uma linha "já existente — não será duplicado" (Seção 5 do pedido de 2026-08-12). */
export type ItemExistenteImportacao = {
  linha: number;
  nome: string;
  cargo?: string;
  empresa?: string;
  /** Critério do match (LinkedIn, e-mail, Nome + Empresa...) — nunca inventado, vem do resultado real da deduplicação. */
  criterio: string;
};

/**
 * Resumo de dry-run antes de importar contatos/empresas — extraído de
 * `routes/importar.tsx` para ser reutilizado também pela importação de
 * contatos dentro da página de uma empresa. Nada é gravado até o usuário
 * clicar em "Confirmar importação"; linhas ambíguas/inválidas/em conflito
 * nunca são importadas automaticamente, mesmo depois da confirmação.
 *
 * `revisao`/`existentesDetalhe` são OPCIONAIS: só a importação geral de
 * contatos (`routes/importar.tsx`) os usa hoje — a importação por empresa
 * (`ImportarContatosEmpresaDialog.tsx`) continua exatamente como antes,
 * sem essas duas seções, sem precisar de nenhuma mudança no chamador.
 */
export function PreviewImportacao({
  titulo,
  bannerEmpresaDestino,
  itens,
  empresasNovas,
  revisao,
  existentesDetalhe,
  existentesTotal,
  amostraProblemas,
  avisoExtra,
  podeConfirmar,
  importando,
  onConfirmar,
  onCancelar,
}: {
  titulo: string;
  /** Seção 14: banner fixo com a empresa de destino, quando a importação tem empresa fixa (por página de empresa). */
  bannerEmpresaDestino?: string;
  itens: { label: string; qtd: number; tone?: "success" | "warning" | "danger" }[];
  /** Seção 8 do pedido de criação automática de empresas — lista "Empresas que serão criadas", com quantidade de contatos vinculados a cada uma. */
  empresasNovas?: {
    nome: string;
    quantidade: number;
    /**
     * Empresa JÁ CADASTRADA que se parece com esta. Presente só quando o
     * vínculo inteligente (src/lib/crm/vinculoEmpresa.ts) encontrou candidato —
     * nunca vincula sozinho, existe para o usuário não criar duplicata por
     * diferença de grafia.
     */
    sugestao?: {
      confianca: string;
      rotulo: string;
      candidatos: { nome: string; evidencias: string[] }[];
    };
  }[];
  /**
   * Seção 2/3 do pedido de 2026-08-12 — REGRA PERMANENTE: fit comercial nunca
   * é critério de exclusão automática. Contatos potencialmente fora do
   * perfil comercial (RH, Financeiro, Jurídico, Marketing, Administrativo…)
   * aparecem aqui, marcados por padrão, para decisão humana — nunca são
   * descartados sozinhos.
   */
  revisao?: {
    itens: ItemRevisaoImportacao[];
    /** Linhas ATUALMENTE marcadas para importar (chave estável = número da linha do CSV). */
    selecionados: Set<number>;
    onToggle: (linha: number) => void;
    onSelecionarTodos: () => void;
    onDesmarcarTodos: () => void;
  };
  /** Seção 5 do pedido — detalhe de "já existente", para auditoria (nunca duplicar). Amostra, não necessariamente exaustiva. */
  existentesDetalhe?: ItemExistenteImportacao[];
  /** Total real de "já existentes" — quando maior que `existentesDetalhe.length`, mostra nota de que a lista é uma amostra (nunca escondida, só resumida). */
  existentesTotal?: number;
  amostraProblemas: string[];
  avisoExtra?: string;
  podeConfirmar: boolean;
  importando: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  return (
    <Card className="border-accent/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {bannerEmpresaDestino && (
          <div className="text-xs font-medium px-2 py-1.5 rounded bg-accent/10 text-accent-foreground">
            {bannerEmpresaDestino}
          </div>
        )}
        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3">
            {itens.map((it) => (
              <div key={it.label} className="p-2">
                <div className="text-[11px] text-muted-foreground leading-tight">{it.label}</div>
                <div
                  className={cn(
                    "text-sm font-semibold",
                    it.tone === "success"
                      ? "text-success"
                      : it.tone === "warning"
                        ? "text-warning-foreground"
                        : it.tone === "danger"
                          ? "text-destructive"
                          : "",
                  )}
                >
                  {it.qtd}
                </div>
              </div>
            ))}
          </div>
        </div>
        {empresasNovas && empresasNovas.length > 0 && (
          <div className="text-xs space-y-1 border rounded p-2 bg-success/5">
            <div className="font-medium text-success">Empresas que serão criadas</div>
            {empresasNovas.map((e) => (
              <div key={e.nome} className="space-y-0.5">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{e.nome}</span>
                  <span>
                    {e.quantidade} contato{e.quantidade === 1 ? "" : "s"}
                  </span>
                </div>
                {e.sugestao && (
                  <div className="ml-2 pl-2 border-l-2 border-warning/50 text-[11px] text-warning-foreground">
                    <div className="font-medium">{e.sugestao.rotulo}</div>
                    {e.sugestao.candidatos.map((c) => (
                      <div key={c.nome}>
                        <span className="font-medium">{c.nome}</span>
                        <span className="text-muted-foreground"> — {c.evidencias.join("; ")}</span>
                      </div>
                    ))}
                    <div className="text-muted-foreground">
                      Confira antes de confirmar: criar esta empresa pode duplicar cadastro.
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {revisao && (
          <div className="text-xs space-y-2 border rounded p-2 bg-warning/5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium text-warning-foreground">
                Revisar antes de importar
                {revisao.itens.length > 0 &&
                  ` (${revisao.selecionados.size}/${revisao.itens.length} marcados)`}
              </div>
              {revisao.itens.length > 1 && (
                <div className="flex gap-1 shrink-0">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px]"
                    onClick={revisao.onSelecionarTodos}
                    disabled={importando}
                  >
                    Selecionar todos
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[11px]"
                    onClick={revisao.onDesmarcarTodos}
                    disabled={importando}
                  >
                    Desmarcar todos
                  </Button>
                </div>
              )}
            </div>
            {revisao.itens.length === 0 ? (
              <div className="text-muted-foreground">
                Nenhum contato precisa de revisão nesta importação.
              </div>
            ) : (
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {revisao.itens.map((item) => {
                  const marcado = revisao.selecionados.has(item.linha);
                  const inputId = `revisao-importar-linha-${item.linha}`;
                  return (
                    <label
                      key={item.linha}
                      htmlFor={inputId}
                      className="flex items-start gap-2 rounded border border-transparent px-1.5 py-1 hover:bg-warning/10 focus-within:ring-1 focus-within:ring-ring cursor-pointer"
                    >
                      <Checkbox
                        id={inputId}
                        checked={marcado}
                        onCheckedChange={() => revisao.onToggle(item.linha)}
                        disabled={importando}
                        aria-label={`Importar ${item.nome || `linha ${item.linha}`}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="font-medium text-foreground">{item.nome || "—"}</span>
                          <span className="text-muted-foreground">{item.cargo || "—"}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {item.empresa && <>{item.empresa} · </>}
                          {item.motivo}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {existentesDetalhe && existentesDetalhe.length > 0 && (
          <div className="text-xs space-y-1 border rounded p-2 bg-muted/30">
            <div className="font-medium">Já existentes — não serão duplicados</div>
            {existentesDetalhe.map((item) => (
              <div key={item.linha} className="text-muted-foreground">
                <span className="font-medium text-foreground">{item.nome || "—"}</span>
                {item.cargo && <> · {item.cargo}</>}
                {item.empresa && <> · {item.empresa}</>}
                <span> — {item.criterio}</span>
              </div>
            ))}
            {typeof existentesTotal === "number" && existentesTotal > existentesDetalhe.length && (
              <div className="text-muted-foreground italic">
                mostrando {existentesDetalhe.length} de {existentesTotal}
              </div>
            )}
          </div>
        )}
        {avisoExtra && <div className="text-xs text-muted-foreground">{avisoExtra}</div>}
        {amostraProblemas.length > 0 && (
          <div className="text-xs text-muted-foreground space-y-0.5">
            <div className="font-medium">Amostra de linhas não importadas automaticamente:</div>
            {amostraProblemas.map((p, i) => (
              <div key={i}>• {p}</div>
            ))}
          </div>
        )}
        <div className="flex gap-2 pt-1">
          <Button size="sm" onClick={onConfirmar} disabled={!podeConfirmar || importando}>
            {importando ? "Importando…" : "Confirmar importação"}
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancelar} disabled={importando}>
            Cancelar
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

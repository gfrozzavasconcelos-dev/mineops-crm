import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Resumo de dry-run antes de importar contatos/empresas — extraído de
 * `routes/importar.tsx` para ser reutilizado também pela importação de
 * contatos dentro da página de uma empresa. Nada é gravado até o usuário
 * clicar em "Confirmar importação"; linhas ambíguas/inválidas/em conflito
 * nunca são importadas automaticamente, mesmo depois da confirmação.
 */
export function PreviewImportacao({
  titulo,
  bannerEmpresaDestino,
  itens,
  empresasNovas,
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
        <div className="grid grid-cols-2 gap-2 text-sm">
          {itens.map((it) => (
            <div
              key={it.label}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-muted/50"
            >
              <span className="text-muted-foreground text-xs">{it.label}</span>
              <span
                className={`font-semibold ${
                  it.tone === "success"
                    ? "text-success"
                    : it.tone === "warning"
                      ? "text-warning-foreground"
                      : it.tone === "danger"
                        ? "text-destructive"
                        : ""
                }`}
              >
                {it.qtd}
              </span>
            </div>
          ))}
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

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExternalLink } from "lucide-react";
import {
  coletarLinkedinsUnicos,
  dividirEmLotes,
  TAMANHO_LOTE_LINKEDIN,
  type ContatoParaLinkedin,
} from "@/lib/crm/linkedinBatch";

/** Texto do trigger — compartilhado pelas duas formas (rótulo e só-ícone) para
 * que a variante compacta nunca descreva o botão de um jeito diferente. */
const TITULO_TRIGGER = "Abre os perfis do LinkedIn dos contatos atualmente filtrados.";
const ARIA_TRIGGER = "Abrir perfis do LinkedIn dos contatos filtrados";

/**
 * Abre em novas abas os perfis do LinkedIn do conjunto de contatos recebido
 * via prop (Seções 11-15 do pedido) — quem chama já aplicou busca/filtros/aba
 * ativa; este componente nunca decide o que está "filtrado", só coleta,
 * deduplica e abre. Em lotes de 10 para nunca travar o navegador; nunca abre
 * a mesma URL duas vezes na mesma operação; detecta bloqueio de pop-up sem
 * tentar contornar a proteção do navegador. Não fala com o CRM/Supabase —
 * só window.open local.
 *
 * TODA a abertura acontece SÍNCRONA dentro do onClick, de propósito: o
 * navegador só autoriza vários window.open enquanto durar a ativação do
 * gesto do usuário. Qualquer `await` antes de abrir (ex.: buscar a lista de
 * contatos na hora do clique) consome a ativação e faz o navegador bloquear
 * as abas — é por isso que a lista de contatos chega pronta por prop.
 */
export function AbrirLinkedinsButton({
  contatos,
  compacto = false,
}: {
  contatos: ContatoParaLinkedin[];
  /**
   * Trigger só com ícone, para cabeçalho estreito — as colunas do Pipeline de
   * /leads têm 280px e o rótulo textual empurraria o contador da etapa para
   * fora. Muda SÓ o botão: diálogo, lotes, contagens e dedupe são
   * exatamente os mesmos das Atividades.
   */
  compacto?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fase, setFase] = useState<"confirmando" | "abrindo" | "concluido" | "bloqueado" | "vazio">(
    "confirmando",
  );
  const [confirmarTodos, setConfirmarTodos] = useState(false);
  const [loteIndex, setLoteIndex] = useState(0);
  const [bloqueadas, setBloqueadas] = useState(0);
  const [aberturasRealizadas, setAberturasRealizadas] = useState(0);
  // Acumuladores síncronos (o state só existe para renderizar — decidir a
  // fase final de uma operação com vários lotes seguidos precisa do total
  // ATÉ AGORA, não do valor ainda desatualizado do último render).
  const totalAbertasRef = useRef(0);
  const totalBloqueadasRef = useRef(0);

  const coleta = coletarLinkedinsUnicos(contatos);
  const lotes = dividirEmLotes(coleta.validos, TAMANHO_LOTE_LINKEDIN);
  const total = coleta.validos.length;

  function abrirClique() {
    totalAbertasRef.current = 0;
    totalBloqueadasRef.current = 0;
    setBloqueadas(0);
    setAberturasRealizadas(0);
    setLoteIndex(0);
    setConfirmarTodos(false);
    setFase(total === 0 ? "vazio" : "confirmando");
    setOpen(true);
  }

  /** window.open sem `noopener` no argumento (perderia a referência de
   * retorno, tornando impossível detectar bloqueio) — em vez disso, zera
   * `.opener` manualmente na aba retornada, mesma proteção contra reverse
   * tabnabbing que `rel="noopener"` daria a um <a>. */
  function abrirNovaAba(href: string): boolean {
    const win = window.open(href, "_blank");
    if (win) {
      win.opener = null;
      return true;
    }
    return false;
  }

  /** Nunca reabre uma URL já aberta NESTA operação (lote anterior) — cada
   * href só passa por window.open uma vez, mesmo se "Próximo lote" for
   * clicado de novo depois de algum erro. */
  function abrirLote(indice: number) {
    const lote = lotes[indice];
    if (!lote || indice < loteIndex) return;
    setFase("abrindo");
    let bloqueadasNoLote = 0;
    let abertasNoLote = 0;
    for (const c of lote) {
      if (abrirNovaAba(c.href)) abertasNoLote++;
      else bloqueadasNoLote++;
    }
    totalAbertasRef.current += abertasNoLote;
    totalBloqueadasRef.current += bloqueadasNoLote;
    setAberturasRealizadas(totalAbertasRef.current);
    setBloqueadas(totalBloqueadasRef.current);
    setLoteIndex(indice + 1);
    const acabou = indice + 1 >= lotes.length;
    if (acabou) {
      // Nunca mostra "Concluído" (sucesso) se nada abriu de verdade.
      setFase(totalAbertasRef.current === 0 ? "bloqueado" : "concluido");
    } else {
      setFase("abrindo");
    }
  }

  function abrirTodosOsLotes(aPartirDe: number) {
    for (let i = aPartirDe; i < lotes.length; i++) abrirLote(i);
  }

  const restantes = total - loteIndex * TAMANHO_LOTE_LINKEDIN;
  const rotuloBotaoPrincipal =
    fase === "abrindo" && loteIndex > 0 && loteIndex < lotes.length
      ? `Abrindo ${loteIndex * TAMANHO_LOTE_LINKEDIN - TAMANHO_LOTE_LINKEDIN + 1}–${Math.min(loteIndex * TAMANHO_LOTE_LINKEDIN, total)} de ${total}`
      : "Abrir LinkedIns";

  return (
    <>
      {compacto ? (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          onClick={abrirClique}
          title={TITULO_TRIGGER}
          aria-label={ARIA_TRIGGER}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={abrirClique}
          title={TITULO_TRIGGER}
          aria-label={ARIA_TRIGGER}
        >
          <ExternalLink className="h-4 w-4 mr-1.5" />
          {rotuloBotaoPrincipal}
        </Button>
      )}

      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) setOpen(false);
        }}
      >
        <DialogContent>
          {fase === "vazio" && (
            <>
              <DialogHeader>
                <DialogTitle>Nenhum LinkedIn encontrado</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                Nenhum contato no resultado filtrado atual tem um LinkedIn válido cadastrado.
              </p>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>Fechar</Button>
              </DialogFooter>
            </>
          )}

          {fase === "confirmando" && !confirmarTodos && (
            <>
              <DialogHeader>
                <DialogTitle>Abrir perfis do LinkedIn?</DialogTitle>
              </DialogHeader>
              <p className="text-sm">
                Serão abertas {Math.min(total, TAMANHO_LOTE_LINKEDIN)} páginas em novas abas
                {total > TAMANHO_LOTE_LINKEDIN
                  ? ` (primeiro lote de ${TAMANHO_LOTE_LINKEDIN} de ${total} encontrados)`
                  : ""}
                .
              </p>
              <div className="text-xs text-muted-foreground space-y-0.5">
                <div>Contatos filtrados: {contatos.length}</div>
                <div>Links válidos: {total}</div>
                <div>Sem LinkedIn: {coleta.semLinkedin}</div>
                <div>Duplicados removidos: {coleta.duplicadosRemovidos}</div>
              </div>
              {total > TAMANHO_LOTE_LINKEDIN && (
                <p className="text-sm text-muted-foreground">
                  Foram encontrados {total} perfis. Abrir o primeiro lote de {TAMANHO_LOTE_LINKEDIN}
                  ?
                </p>
              )}
              <DialogFooter>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
                {total > TAMANHO_LOTE_LINKEDIN && (
                  <Button variant="outline" onClick={() => setConfirmarTodos(true)}>
                    Abrir todos ({total})
                  </Button>
                )}
                <Button onClick={() => abrirLote(0)}>
                  {total > TAMANHO_LOTE_LINKEDIN
                    ? `Abrir ${TAMANHO_LOTE_LINKEDIN}`
                    : `Abrir ${total} perfis`}
                </Button>
              </DialogFooter>
            </>
          )}

          {fase === "confirmando" && confirmarTodos && (
            <>
              <DialogHeader>
                <DialogTitle>Abrir todos os {total} perfis?</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                Isto abre {lotes.length} lotes de até {TAMANHO_LOTE_LINKEDIN} abas seguidos, sem
                pausa entre eles — pode deixar o navegador lento por alguns segundos.
              </p>
              <DialogFooter>
                <Button variant="ghost" onClick={() => setConfirmarTodos(false)}>
                  Voltar
                </Button>
                <Button onClick={() => abrirTodosOsLotes(0)}>Abrir todos</Button>
              </DialogFooter>
            </>
          )}

          {fase === "abrindo" && (
            <>
              <DialogHeader>
                <DialogTitle>{rotuloBotaoPrincipal}</DialogTitle>
              </DialogHeader>
              {bloqueadas > 0 && (
                <p className="text-sm text-destructive">
                  O navegador bloqueou algumas abas. Autorize pop-ups para este CRM e tente
                  novamente.
                </p>
              )}
              <DialogFooter>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  Fechar
                </Button>
                {loteIndex < lotes.length && (
                  <Button onClick={() => abrirLote(loteIndex)}>
                    Próximo lote ({Math.min(restantes, TAMANHO_LOTE_LINKEDIN)})
                  </Button>
                )}
              </DialogFooter>
            </>
          )}

          {fase === "concluido" && (
            <>
              <DialogHeader>
                <DialogTitle>Concluído</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                {aberturasRealizadas} de {total} perfis abertos.
              </p>
              {bloqueadas > 0 && (
                <p className="text-sm text-destructive">
                  O navegador bloqueou algumas abas. Autorize pop-ups para este CRM e tente
                  novamente.
                </p>
              )}
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>Fechar</Button>
              </DialogFooter>
            </>
          )}

          {fase === "bloqueado" && (
            <>
              <DialogHeader>
                <DialogTitle>Algumas abas foram bloqueadas</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-destructive">
                O navegador bloqueou algumas abas. Autorize pop-ups para este CRM e tente novamente.
              </p>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>Fechar</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

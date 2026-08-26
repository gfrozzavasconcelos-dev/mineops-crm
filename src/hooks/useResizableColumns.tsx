import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

/**
 * Larguras de coluna ajustáveis por arraste, estilo Excel (2026-08-22, pedido
 * explícito — exemplificado com as linhas entre "Contato | Empresa | Cargo /
 * Área | ..."). Persistidas por navegador via localStorage (preferência de
 * TELA, nunca dado comercial — nunca grava no Supabase). `storageKey` isola
 * por tabela (ex.: "col-widths:contatos") para o resize de uma tela nunca
 * afetar outra.
 *
 * Uso: aplicar as larguras num `<colgroup>` (uma `<col ref={registerCol(key)}
 * style={{width}}>` por coluna, na mesma ordem das células) com
 * `<Table className="table-fixed">` — só assim a largura do cabeçalho e do
 * corpo ficam garantidamente iguais, sem precisar repetir `style` em toda
 * `<TableCell>`. Cada `<TableHead>` redimensionável precisa de
 * `className="relative"` para a alça (`ColumnResizeHandle`) se posicionar na
 * borda direita.
 *
 * Correção de performance (2026-08-22, achado real — "resize travado/lento,
 * feedback de drag ruim"): a versão anterior chamava `setState` a cada
 * `mousemove`, disparando um re-render da PÁGINA INTEIRA (as 50 linhas da
 * tabela, com Selects/badges por célula) a cada pixel arrastado — exatamente
 * a causa do travamento percebido. Agora, durante o arraste, a largura é
 * escrita DIRETO no DOM via ref (`col.style.width`), sem passar pelo React —
 * o React só é atualizado (`setState`) UMA vez, no `pointerup`, para
 * persistir o valor final. Pointer Events + `setPointerCapture` (em vez de
 * `mousemove`/`mouseup` em `window`) garantem que o arraste continue
 * recebendo eventos mesmo em movimentos rápidos ou saindo da área da alça.
 */
export function useResizableColumns(storageKey: string, defaults: Record<string, number>) {
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return defaults;
    try {
      const salvo = window.localStorage.getItem(storageKey);
      if (!salvo) return defaults;
      return { ...defaults, ...(JSON.parse(salvo) as Record<string, number>) };
    } catch {
      return defaults;
    }
  });
  const colRefs = useRef<Record<string, HTMLTableColElement | null>>({});
  const dragRef = useRef<{
    key: string;
    startX: number;
    startWidth: number;
    largura: number;
  } | null>(null);

  const registerCol = useCallback(
    (key: string) => (el: HTMLTableColElement | null) => {
      colRefs.current[key] = el;
    },
    [],
  );

  // Persiste só quando o valor de fato mudou (nunca no primeiro render, que já
  // veio do próprio localStorage) — evita um write inútil a cada montagem.
  const primeiraRenderizacao = useRef(true);
  useEffect(() => {
    if (primeiraRenderizacao.current) {
      primeiraRenderizacao.current = false;
      return;
    }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(widths));
    } catch {
      // Armazenamento indisponível (modo privado, quota etc.) — o resize
      // continua funcionando só em memória, nunca quebra a tela por isso.
    }
  }, [storageKey, widths]);

  function startResize(key: string) {
    return (e: ReactPointerEvent<HTMLDivElement>) => {
      // Nunca propaga para o cabeçalho (que abre o popover de filtro no
      // clique) nem permite seleção de texto durante o arraste.
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const startWidth = widths[key] ?? defaults[key] ?? 150;
      dragRef.current = { key, startX: e.clientX, startWidth, largura: startWidth };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const largura = Math.max(80, drag.startWidth + (e.clientX - drag.startX));
    drag.largura = largura;
    // Escrita imperativa — nunca `setState` aqui (ver docstring: é exatamente
    // isto que elimina o re-render da tabela inteira a cada pixel arrastado).
    const col = colRefs.current[drag.key];
    if (col) col.style.width = `${largura}px`;
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    // ÚNICO setState do arraste inteiro — comita a largura final no React
    // (e, pelo efeito acima, no localStorage).
    setWidths((atual) =>
      atual[drag.key] === drag.largura ? atual : { ...atual, [drag.key]: drag.largura },
    );
  }

  return { widths, registerCol, startResize, onPointerMove, onPointerUp };
}

/** Alça de arraste na borda direita de um `<TableHead className="relative">`. */
export function ColumnResizeHandle({
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionar coluna"
      title="Arrastar para redimensionar"
      // w-2 é a hit-area (confortável para o clique); a linha visual em si é
      // o span de 1px centralizado — nunca a hit-area inteira pintada, senão
      // a borda entre colunas fica grossa demais quando não está em hover.
      // `group` marca o hover/active DESTA alça para o span filho reagir,
      // mesmo o ponteiro nunca estando literalmente sobre 1px de largura.
      className="group absolute right-0 top-0 z-10 -mr-1 h-full w-2 cursor-col-resize touch-none select-none"
    >
      <span className="mx-auto block h-full w-px bg-transparent group-hover:bg-accent group-active:bg-accent" />
    </div>
  );
}

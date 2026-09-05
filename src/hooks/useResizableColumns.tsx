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
  /**
   * Qual coluna está sendo arrastada AGORA (null quando nenhuma). Existe só
   * para a alça se destacar durante o arraste: `:active` do CSS não serve
   * aqui porque `setPointerCapture` mantém os eventos na alça original mesmo
   * com o ponteiro longe dela, e o navegador deixa de aplicar `:active` assim
   * que o ponteiro sai do elemento. Um `useState` por ARRASTE (não por pixel)
   * não recria o problema de performance de 2026-08-22: muda 2 vezes por
   * arraste (início e fim), nunca a cada `pointermove`.
   */
  const [colunaArrastando, setColunaArrastando] = useState<string | null>(null);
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
      setColunaArrastando(key);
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
    setColunaArrastando(null);
    e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    // ÚNICO setState do arraste inteiro — comita a largura final no React
    // (e, pelo efeito acima, no localStorage).
    setWidths((atual) =>
      atual[drag.key] === drag.largura ? atual : { ...atual, [drag.key]: drag.largura },
    );
  }

  return { widths, registerCol, startResize, onPointerMove, onPointerUp, colunaArrastando };
}

/**
 * Alça de arraste na borda direita de um `<TableHead className="relative">`.
 *
 * DESCOBERTA VISUAL (2026-09-05): antes, a linha era `bg-transparent` em
 * repouso — o divisor só existia no hover, então não havia nada indicando que
 * a coluna era redimensionável; o usuário só descobria por acidente. Agora ela
 * tem três estados:
 *
 *   repouso    `bg-border/70`  — traço de 1px discreto, mesma família de cor
 *                               das bordas da tabela (nunca "grade pesada":
 *                               é 1px, translúcido, e só nas colunas
 *                               redimensionáveis);
 *   hover      `bg-accent`     — fica nítido ao aproximar o ponteiro;
 *   arrastando `bg-accent` + 2px — claramente ativo enquanto arrasta.
 *
 * A HIT-AREA continua sendo o `div` de 10px (`w-2.5`, deslocado por `-mr-1`
 * para ficar centrado na borda) — confortável para o clique sem engrossar
 * nada: a linha PINTADA continua com 1px. Nenhuma largura de coluna muda,
 * nenhum espaço é adicionado e nenhum conteúdo é deslocado (o elemento é
 * `absolute`).
 */
export function ColumnResizeHandle({
  onPointerDown,
  onPointerMove,
  onPointerUp,
  arrastando = false,
}: {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  /** `true` enquanto ESTA coluna está sendo arrastada (ver `colunaArrastando`). */
  arrastando?: boolean;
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
      data-arrastando={arrastando || undefined}
      className="group absolute right-0 top-0 z-10 -mr-1 h-full w-2.5 cursor-col-resize touch-none select-none"
    >
      <span
        className={
          "mx-auto block h-full transition-[background-color,width] duration-100 " +
          // `bg-accent!` (important) de propósito: no Tailwind v4 as variantes
          // são geradas dentro de `:where(...)`, que ZERA a especificidade —
          // `group-hover:bg-accent` empatava com `bg-border/70` e perdia por
          // ordem de folha de estilo (verificado ao vivo: a regra existia, a
          // alça estava em `:hover`, e a cor não mudava). O important resolve
          // o empate sem depender da ordem em que o Tailwind emite as classes.
          (arrastando ? "w-0.5 bg-accent" : "w-px bg-border/70 group-hover:bg-accent!")
        }
      />
    </div>
  );
}

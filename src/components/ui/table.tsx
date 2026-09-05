import * as React from "react";

import { cn } from "@/lib/utils";

const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    // SEM overflow-auto (achado do redesign "Precision Enterprise", Seção
    // 16/9): qualquer valor de overflow diferente de "visible" aqui — mesmo
    // "auto" sem nunca chegar a rolar de verdade — vira o "containing block"
    // de posicionamento para QUALQUER sticky dentro da tabela (quirk de CSS:
    // overflow não-visible sempre estabelece um scroll container, mesmo sem
    // scrollbar visível), o que quebra TableHeader sticky relativo à janela.
    // Nenhuma tabela do produto precisa de rolagem horizontal própria hoje —
    // a estratégia responsiva (Seção 20) é esconder colunas secundárias em
    // telas estreitas, nunca rolar a tabela inteira de lado.
    <div className="relative w-full">
      <table ref={ref} className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  ),
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  // sticky top-0 (redesign "Precision Enterprise", Seção 16 — DataTable
  // único): nenhuma tabela do produto tinha cabeçalho fixo até aqui — corrigido
  // de uma vez para TODA tabela que usa este primitive (Empresas, Contatos,
  // Negócios, Tarefas, drill-downs), nunca por página. bg-card (não
  // bg-background) porque toda tabela do produto hoje vive dentro de um
  // <Card> branco — sem isso o conteúdo rolando por baixo apareceria através
  // do cabeçalho. Não há header de app fixo no desktop (só no mobile, e esse
  // sai do fluxo ao rolar) — top-0 nunca colide com outro elemento fixo.
  <thead
    ref={ref}
    className={cn("sticky top-0 z-10 bg-card [&_tr]:border-b", className)}
    {...props}
  />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        "border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted",
        className,
      )}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      // overflow-hidden (2026-08-22, achado real — "conteúdo invade a coluna
      // vizinha" em tabelas com largura fixa/redimensionável): sem isto, um
      // filho que não encolhe (ex.: `<Select>` com nome de empresa longo,
      // `w-auto` sem `min-w-0`) renderiza visualmente por cima do cabeçalho
      // seguinte em vez de ser recortado no limite da própria coluna. Nunca
      // afeta o dropdown do Select em si — ele é portalado (Radix Portal),
      // fora da árvore desta célula. Seguro em tabelas com table-layout
      // auto também: só recorta o que já estaria overflowing.
      "h-10 px-2 text-left align-middle font-medium text-muted-foreground overflow-hidden [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className,
    )}
    {...props}
  />
));
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      // Ver comentário equivalente em TableHead — mesma correção, mesmo motivo.
      "p-2 align-middle overflow-hidden [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      className,
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
));
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };

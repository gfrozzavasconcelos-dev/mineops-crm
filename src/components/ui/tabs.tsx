import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

/**
 * 3 variantes semânticas (refatoração de hierarquia visual, 2026-09-04) —
 * antes toda "fileira de opções" usava o mesmo visual (o padrão Radix
 * default) ou copiava manualmente `className="h-auto flex-wrap justify-start
 * gap-1 p-1"` em mais de uma dezena de lugares — navegação, segmentação e
 * filtro ficavam visualmente indistinguíveis. `TabsList`/`TabsTrigger` agora
 * aceitam `variant` (default `"segmented"`, então nenhum consumidor existente
 * muda de aparência sem optar por um `variant` novo):
 *
 * - "segmented" (padrão — visual inalterado): escolha mutuamente exclusiva
 *   dentro do contexto atual (ex.: "Geral do CRM | Por empresa"). Cápsula com
 *   fundo (`bg-muted`), a opção ativa vira um "cartão" sutil por cima.
 * - "primary": navegação entre GRANDES seções da página (ex.: as 4 abas de
 *   Indicadores Comerciais). Precisa parecer navegação, não um grupo de
 *   botões soltos: sem fundo, sublinhado no item ativo, peso tipográfico
 *   maior quando ativo, nunca sombra.
 * - "filter": fileira de opções que naturalmente cresce e quebra linha (ex.:
 *   janela de tempo/tipo/ação em Atividades). Cada opção é uma cápsula
 *   própria com borda, sem container comum — visual de filtro, não de tab.
 *
 * `TabsList` e `TabsTrigger` recebem o MESMO `variant` — a variante descreve
 * o par inteiro, nunca um dos dois isoladamente.
 */
const tabsListVariants = cva("text-muted-foreground", {
  variants: {
    variant: {
      segmented: "inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1",
      primary: "inline-flex h-auto items-center gap-4 border-b border-border bg-transparent p-0",
      filter: "flex h-auto flex-wrap items-center justify-start gap-1.5 bg-transparent p-0",
    },
  },
  defaultVariants: { variant: "segmented" },
});

const tabsTriggerVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap text-sm font-medium ring-offset-background cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        segmented:
          "rounded-md px-3 py-1 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm",
        primary:
          "rounded-none border-b-2 border-transparent px-0.5 pb-2 pt-1 text-muted-foreground hover:text-foreground data-[state=active]:border-accent data-[state=active]:text-foreground data-[state=active]:font-semibold",
        filter:
          "rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground hover:bg-muted data-[state=active]:border-accent/40 data-[state=active]:bg-accent/10 data-[state=active]:text-accent data-[state=active]:font-semibold",
      },
    },
    defaultVariants: { variant: "segmented" },
  },
);

type TabsListProps = React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>;

const TabsList = React.forwardRef<React.ElementRef<typeof TabsPrimitive.List>, TabsListProps>(
  ({ className, variant, ...props }, ref) => (
    <TabsPrimitive.List
      ref={ref}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  ),
);
TabsList.displayName = TabsPrimitive.List.displayName;

type TabsTriggerProps = React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> &
  VariantProps<typeof tabsTriggerVariants>;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  TabsTriggerProps
>(({ className, variant, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(tabsTriggerVariants({ variant }), className)}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };

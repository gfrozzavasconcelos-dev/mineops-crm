import { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="text-sm text-muted-foreground mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/**
 * `@container` (redesign "Precision Enterprise", Seção 20 — responsividade):
 * grades de métrica (KpiSection/MetricRow) usam breakpoints `@sm/@lg/@4xl`
 * daqui em diante — CONTAINER queries, nunca `sm/lg` (viewport). Achado real:
 * com a sidebar fixa (~256px), um viewport de 1024px sobra só ~745px de
 * conteúdo — `lg:grid-cols-5` (calibrado para 1024px de VIEWPORT) disparava
 * mesmo sem espaço real, truncando rótulos ("Convites envi…", "Empresas
 * se…"). `@container` faz cada grade reagir à largura REAL disponível aqui
 * dentro, nunca ao viewport inteiro — correto em qualquer largura de
 * sidebar/tela, inclusive dentro de um drawer/painel mais estreito no futuro.
 */
export function PageShell({ children }: { children: ReactNode }) {
  return <div className="@container p-6 max-w-[1600px] mx-auto">{children}</div>;
}

/**
 * Estado de carregamento/erro/não-encontrado para páginas individuais (Dashboard,
 * Contato, Empresa, Negócio). Retorna o bloco a exibir no lugar do conteúdo
 * principal, ou `null` quando já é seguro renderizar os dados reais — nunca deixa
 * a tela presa em "Carregando…" para sempre se a consulta falhar, e nunca mostra
 * erro real como se fosse "não encontrado".
 */
export function QueryState({
  isLoading,
  isError,
  isEmpty,
  loadingLabel = "Carregando…",
  errorLabel = "Erro ao carregar dados — verifique sua conexão e atualize a página.",
  emptyLabel = "Registro não encontrado.",
  onRetry,
  isRetrying,
}: {
  isLoading: boolean;
  isError: boolean;
  isEmpty: boolean;
  loadingLabel?: string;
  errorLabel?: string;
  emptyLabel?: string;
  /** Política conservadora de retry (achado da auditoria global): só para
   * falhas de LEITURA (esta é sempre uma query, nunca uma mutation) — o
   * refetch é idempotente por natureza. Opcional e retrocompatível: quem não
   * passar `onRetry` continua vendo só a mensagem, como antes. */
  onRetry?: () => void;
  isRetrying?: boolean;
}) {
  if (isLoading) return <div className="text-muted-foreground">{loadingLabel}</div>;
  if (isError) {
    return (
      <div className="text-destructive flex items-center gap-3">
        <span>{errorLabel}</span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="text-sm underline hover:no-underline disabled:opacity-50 shrink-0"
          >
            {isRetrying ? "Tentando…" : "Tentar novamente"}
          </button>
        )}
      </div>
    );
  }
  if (isEmpty) return <div className="text-muted-foreground">{emptyLabel}</div>;
  return null;
}

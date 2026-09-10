import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Sem isso, staleTime padrão é 0 — qualquer refoco de janela ou remontagem
        // de componente refaz a query imediatamente, mesmo com dados recentes.
        // 30s é suficiente para listas comerciais que não mudam a cada segundo,
        // sem deixar a tela visivelmente desatualizada.
        staleTime: 30_000,
        // Evita refetch agressivo ao alternar abas — principal causa de
        // "lentidão" percebida ao voltar para o CRM. Toda escrita invalida
        // explicitamente o que precisa (src/lib/crm/cacheKeys.ts), então o
        // dado não depende do refoco de janela para ficar correto.
        refetchOnWindowFocus: false,
        // Reduz espera acumulada em caso de erro/timeout (ex.: cold start do Supabase) —
        // o padrão da lib é 3 tentativas com backoff, o que soma bastante tempo de espera.
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Prefetch do CHUNK da rota ao passar o mouse/foco no link (auditoria de
    // performance, 2026-09-10). Cada rota é um chunk próprio de 20–49 KB
    // (contatos 41 KB, indicadores 49 KB, leads 27 KB…) que, sem isso, só
    // começava a baixar DEPOIS do clique — o download entrava inteiro no
    // caminho crítico clique→pintura. Com "intent" ele chega antes.
    //
    // Custo em requisições ao banco: ZERO. Nenhuma rota deste CRM usa
    // `loader`/`beforeLoad` com consulta (as duas únicas com `beforeLoad` —
    // alta-prioridade-sem-abordagem e conectados-sem-mensagem — são
    // `redirect()` puro, síncrono); todo dado vem de `useQuery` dentro do
    // componente, que só monta na navegação real. Ou seja: preload aqui
    // busca código, nunca dado — não conflita com o trabalho de redução de
    // requests das auditorias anteriores.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};

import { createFileRoute, redirect } from "@tanstack/react-router";

// Rota confirmada órfã na auditoria global (nenhum <Link>/navigate para ela em
// todo o app) e duplicada: o mesmo critério (prioridade Alta + status "Não
// abordado") já existe como view nativa de /contatos (`views.ts`,
// "alta-prioridade-sem-abordagem"), com o mesmo ViewSelector, mesma
// paginação/filtros/ações da listagem principal — não uma implementação à
// parte via ContatosDedicatedView. Em vez de manter duas fontes da mesma
// regra ou apagar a URL (alguém pode tê-la salva/compartilhada), redireciona
// para a visão canônica — preserva a URL, elimina a duplicação.
export const Route = createFileRoute("/alta-prioridade-sem-abordagem")({
  beforeLoad: () => {
    throw redirect({ to: "/contatos", search: { view: "alta-prioridade-sem-abordagem" } });
  },
});

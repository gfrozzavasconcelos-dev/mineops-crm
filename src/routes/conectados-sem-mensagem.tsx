import { createFileRoute, redirect } from "@tanstack/react-router";

// Redundante com "/sem-abordagem-comercial" desde a reestruturação de status/
// abordagem/cadência: as duas passaram a medir EXATAMENTE a mesma população
// (conectado + sem evidência de comunicação, hoje status === "Conectado" —
// ver isSemAbordagemComercial, situacao.ts). Em vez de manter dois cards/
// rotas para o mesmo predicado ou apagar a URL (alguém pode tê-la salva),
// redireciona para a visão preferida — preserva a URL, elimina a duplicação.
export const Route = createFileRoute("/conectados-sem-mensagem")({
  beforeLoad: () => {
    throw redirect({ to: "/sem-abordagem-comercial" });
  },
});

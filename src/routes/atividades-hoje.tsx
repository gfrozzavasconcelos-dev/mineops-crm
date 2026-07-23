import { createFileRoute } from "@tanstack/react-router";
import { AtividadesJanelaFixaView } from "@/components/atividades/AtividadesJanelaFixaView";

export const Route = createFileRoute("/atividades-hoje")({
  component: () => <AtividadesJanelaFixaView janela="hoje" />,
});

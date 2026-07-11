import { createFileRoute } from "@tanstack/react-router";
import { AltaPrioridadeView } from "@/components/dashboard/AltaPrioridadeView";

export const Route = createFileRoute("/alta-prioridade")({
  component: AltaPrioridadeView,
});

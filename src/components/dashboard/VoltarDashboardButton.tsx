import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

/** Botão padrão de retorno usado por todas as visões dedicadas abertas a partir de um card do Dashboard. */
export function VoltarDashboardButton() {
  return (
    <Button variant="outline" size="sm" asChild>
      <Link to="/">
        <ArrowLeft className="h-4 w-4 mr-1" /> Voltar ao Dashboard
      </Link>
    </Button>
  );
}

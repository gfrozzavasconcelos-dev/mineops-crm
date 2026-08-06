import { JornadaComercial } from "./JornadaComercial";
import type { ModeloComercialContato } from "@/lib/crm/modeloComercial";

/**
 * Jornada comercial dentro de uma célula de tabela densa (Atividades, Tarefas).
 *
 * Existe para que Atividades, Tarefas e Alta prioridade não escrevam três vezes
 * a mesma sequência "carregando / sem contato / jornada compacta" — e sobretudo
 * para que os três distingam os mesmos três casos, que significam coisas
 * diferentes e nunca podem virar o mesmo traço:
 *
 *   carregando        → as interações ainda estão vindo; "—" aqui mentiria
 *                       dizendo que não há jornada.
 *   sem contato       → a linha não tem um contato confiável para atribuir a
 *                       jornada (tarefa com 0 ou vários contatos).
 *   modelo ausente    → o contato existe mas ficou fora do lote consultado.
 */
export function JornadaCelula({
  modelo,
  nomePorResponsavel,
  carregando = false,
  /** Texto do traço quando não há contato único a que atribuir a jornada. */
  motivoAusencia,
}: {
  modelo: ModeloComercialContato | undefined;
  nomePorResponsavel?: Record<string, string>;
  carregando?: boolean;
  motivoAusencia?: string;
}) {
  if (carregando && !modelo) {
    return (
      <span className="text-xs text-muted-foreground" aria-live="polite">
        carregando…
      </span>
    );
  }
  if (!modelo) {
    return (
      <span className="text-muted-foreground text-sm" title={motivoAusencia}>
        —
      </span>
    );
  }
  return <JornadaComercial modelo={modelo} nomePorResponsavel={nomePorResponsavel} compacto />;
}

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateBR } from "@/lib/crm/format";
import {
  derivarMarcosJornada,
  type MarcoComercial,
  type MarcoJornada,
  type ModeloComercialContato,
} from "@/lib/crm/modeloComercial";

/**
 * Jornada comercial de um contato em chips compactos — o objetivo é responder
 * "em que estágio este contato está?" SEM abrir o perfil.
 *
 * Consome o modelo DERIVADO (src/lib/crm/modeloComercial.ts) e não decide nada:
 * nenhuma regra de negócio vive aqui. Se um marco aparece ou não é decisão do
 * domínio, nunca deste componente.
 *
 * Acessibilidade: cada chip tem TEXTO, nunca só cor (um chip verde não pode ser
 * a única informação). O tooltip é acionável por teclado porque o gatilho é um
 * `<button>` real, e o mesmo conteúdo vai no `aria-label` — quem usa leitor de
 * tela recebe data, responsável e origem sem depender do hover.
 */

/** Origem da evidência em texto — o usuário precisa saber o quanto confiar. */
const TEXTO_ORIGEM: Record<MarcoComercial["origem"], string> = {
  evento: "registrado como interação",
  transicao: "comprovado pelo histórico de mudança de status",
  status: "deduzido do status atual, sem data nem responsável registrados",
  ausente: "sem registro",
};

function Chip({
  rotulo,
  detalhe,
  tom,
  nomeResponsavel,
}: {
  rotulo: string;
  detalhe: MarcoComercial | null;
  tom: MarcoJornada["tom"];
  nomeResponsavel?: string | null;
}) {
  const classe =
    tom === "avanco"
      ? "bg-success/15 text-success border-success/30"
      : tom === "pendencia"
        ? "bg-destructive/10 text-destructive border-destructive/30"
        : "bg-secondary text-secondary-foreground";

  const partes: string[] = [rotulo];
  if (detalhe) {
    if (detalhe.em) partes.push(`em ${formatDateBR(detalhe.em)}`);
    if (nomeResponsavel) partes.push(`por ${nomeResponsavel}`);
    if (detalhe.canal) partes.push(`via ${detalhe.canal}`);
    partes.push(TEXTO_ORIGEM[detalhe.origem]);
  }
  const descricao = partes.join(" · ");

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          // Só informa; não navega nem altera nada. `stopPropagation` evita
          // disparar o clique da linha da tabela ao consultar o detalhe.
          onClick={(e) => e.stopPropagation()}
          aria-label={descricao}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
        >
          <Badge variant="outline" className={`${classe} text-[10px] px-1.5 py-0 font-normal`}>
            {rotulo}
          </Badge>
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-[260px] text-xs">{descricao}</TooltipContent>
    </Tooltip>
  );
}

export function JornadaComercial({
  modelo,
  nomePorResponsavel = {},
  compacto = false,
}: {
  modelo: ModeloComercialContato;
  /** id → nome, para o tooltip mostrar quem, não um UUID. */
  nomePorResponsavel?: Record<string, string>;
  /** Em tabela densa, esconde os marcos menos decisivos. */
  compacto?: boolean;
}) {
  const nome = (id: string | null) => (id ? (nomePorResponsavel[id] ?? null) : null);

  // ORDEM = ordem do fluxo comercial. Só marcos que OCORRERAM entram, mais as
  // pendências (que são exatamente o que exige ação). A decisão de QUAL marco
  // vira chip (nunca duplicar o Status ao lado) é regra de domínio, não de UI
  // — vive em derivarMarcosJornada (modeloComercial.ts), testável sem
  // renderizar nada.
  const marcos = derivarMarcosJornada(modelo, compacto);

  if (marcos.length === 0) {
    // "Sem abordagem" só quando é VERDADE (modelo.abordado === false) — nunca
    // quando o Status sozinho já implica abordagem (ex.: "Em nutrição") mas
    // nenhuma interação real específica está registrada: dizer "Sem
    // abordagem" ali contradiria o próprio badge de Status ao lado. Um traço
    // neutro é honesto: o Status já contou a história, não há chip extra que
    // acrescente algo.
    if (!modelo.abordado) {
      return (
        <span className="text-xs text-muted-foreground" title="Nenhum marco comercial registrado">
          Sem abordagem
        </span>
      );
    }
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {marcos.map((m) => (
        <Chip
          key={m.chave}
          rotulo={m.rotulo}
          detalhe={m.marco.ocorreu ? m.marco : null}
          tom={m.tom}
          nomeResponsavel={nome(m.marco.responsavelId)}
        />
      ))}
    </span>
  );
}

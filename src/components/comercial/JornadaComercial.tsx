import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateBR } from "@/lib/crm/format";
import type { MarcoComercial, ModeloComercialContato } from "@/lib/crm/modeloComercial";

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
  status: "deduzido do status atual, sem data nem responsável registrados",
  ausente: "sem registro",
};

type Marco = {
  chave: string;
  rotulo: string;
  marco: MarcoComercial;
  /** Verde = avanço comercial confirmado; âmbar = pendência; cinza = neutro. */
  tom: "neutro" | "avanco" | "pendencia";
};

function Chip({
  rotulo,
  detalhe,
  tom,
  nomeResponsavel,
}: {
  rotulo: string;
  detalhe: MarcoComercial | null;
  tom: Marco["tom"];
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
  // pendências (que são exatamente o que exige ação).
  const marcos: Marco[] = [];

  if (modelo.conexao.estado === "conectado") {
    marcos.push({
      chave: "conectado",
      rotulo: "Conectado",
      marco: modelo.conexao.aceite,
      tom: "neutro",
    });
  } else if (modelo.conexao.estado === "convite_enviado") {
    marcos.push({
      chave: "convite",
      rotulo: "Convite enviado",
      marco: modelo.conexao.convite,
      tom: "neutro",
    });
  } else if (modelo.conexao.estado === "nao_aceitou") {
    marcos.push({
      chave: "nao-aceitou",
      rotulo: "Não aceitou",
      marco: modelo.conexao.convite,
      tom: "pendencia",
    });
  } else if (modelo.conexao.estado === "sem_aceite_encerrado") {
    marcos.push({
      chave: "sem-aceite",
      rotulo: "Verificações sem aceite",
      marco: modelo.conexao.convite,
      tom: "pendencia",
    });
  }

  if (modelo.apresentacao.ocorreu) {
    marcos.push({
      chave: "apresentacao",
      rotulo: "Apresentação",
      marco: modelo.apresentacao,
      tom: "neutro",
    });
  }
  if (!compacto && modelo.followUpApresentacao.ocorreu) {
    marcos.push({
      chave: "fup-apresentacao",
      rotulo: "Follow-up apres.",
      marco: modelo.followUpApresentacao,
      tom: "neutro",
    });
  }
  if (modelo.resposta.ocorreu) {
    marcos.push({ chave: "resposta", rotulo: "Respondeu", marco: modelo.resposta, tom: "avanco" });
  }

  // Evidência de comunicação sem marco específico (ex.: e-mail/ligação de teor
  // ambíguo, ou status "Abordado" genérico sem apresentação/abordagem/resposta
  // registrada) — nunca esconder que houve abordagem só porque não sabemos o
  // teor exato (Seção 13: indicar de forma objetiva quando existir evidência).
  if (modelo.abordado && !modelo.apresentacao.ocorreu && !modelo.abordagem.ocorreu && !modelo.resposta.ocorreu) {
    marcos.push({
      chave: "comunicacao",
      rotulo: "Comunicação enviada",
      marco: { ocorreu: true, em: null, responsavelId: null, canal: null, origem: "status" },
      tom: "neutro",
    });
  }

  // PORTFÓLIO: a pendência é o sinal mais acionável do fluxo — nunca esconder.
  if (modelo.portfolio.pendente) {
    marcos.push({
      chave: "portfolio-pendente",
      rotulo: "Portfólio pendente",
      marco: modelo.portfolio.solicitado,
      tom: "pendencia",
    });
  } else if (modelo.portfolio.solicitado.ocorreu && !compacto) {
    marcos.push({
      chave: "portfolio-solicitado",
      rotulo: "Portfólio solicitado",
      marco: modelo.portfolio.solicitado,
      tom: "avanco",
    });
  }
  if (modelo.portfolio.enviado.ocorreu) {
    marcos.push({
      chave: "portfolio-enviado",
      rotulo: modelo.portfolio.aguardandoRetorno
        ? "Portfólio enviado · aguardando"
        : "Portfólio enviado",
      marco: modelo.portfolio.enviado,
      tom: "avanco",
    });
  }

  if (modelo.abordagem.ocorreu) {
    marcos.push({
      chave: "abordagem",
      rotulo: "Abordagem direta",
      marco: modelo.abordagem,
      tom: "avanco",
    });
  }

  if (modelo.situacao === "Reunião agendada" || modelo.situacao === "Em qualificação") {
    marcos.push({
      chave: "reuniao",
      rotulo: modelo.situacao,
      marco: modelo.abordagem,
      tom: "avanco",
    });
  }
  if (modelo.situacao === "Convertido em oportunidade") {
    marcos.push({
      chave: "oportunidade",
      rotulo: "Oportunidade",
      marco: modelo.abordagem,
      tom: "avanco",
    });
  }
  if (modelo.situacao === "Cliente") {
    // Rótulo "Ganho" (reestruturação de ponta a ponta, 2026-08-08) — cobre
    // tanto o status oficial novo "Ganho" quanto o legado "Cliente" (mesma
    // situação D9, ver situacaoComercialPorStatus em situacao.ts).
    marcos.push({ chave: "cliente", rotulo: "Ganho", marco: modelo.abordagem, tom: "avanco" });
  }
  if (modelo.situacao === "Encerrado") {
    marcos.push({
      chave: "encerrado",
      rotulo: "Encerrado",
      marco: modelo.abordagem,
      tom: "neutro",
    });
  }

  if (marcos.length === 0) {
    return (
      <span className="text-xs text-muted-foreground" title="Nenhum marco comercial registrado">
        Sem abordagem
      </span>
    );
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

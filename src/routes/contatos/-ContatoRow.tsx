import { memo } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Filter } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import {
  InlineText,
  InlineSelect,
  InlineBadgeSelect,
  InlineMultiSelect,
} from "@/components/InlineEdit";
import { ClickableCellValue } from "@/components/FilterableColumnHeader";
import { ActivityBadge } from "@/components/ActivityBadge";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import {
  AREAS,
  SENIORIDADES,
  PRIORIDADE_CONTATO,
  CANAIS_CONVERSA,
  SERVICOS_PRODUTOS_CONTATO,
  normalizarArrayServicosProduto,
  getOpcoesStatusComLegado,
} from "@/lib/crm/constants";
import { classificarSenioridadeContato } from "@/lib/crm/classify";
import {
  getTipoAtividadeContato,
  getDescricaoAtividadeContato,
  diasDeAtraso,
} from "@/lib/crm/atividades";
import { contatoTemFollowupVencido, contatoTemFollowupHoje } from "@/lib/crm/verificacoesAceite";
import type { Contato } from "./index";

// Mesmo padrão de módulo-level já usado em index.tsx (evita recriar a cada
// render de cada linha) — redefinido aqui porque as constantes de lá não são
// exportadas (nenhum outro consumidor precisava, até agora).
const AREA_OPTIONS = AREAS.map((a) => ({ value: a, label: a }));
const SENIORIDADE_OPTIONS = SENIORIDADES.map((s) => ({ value: s, label: s }));

/**
 * Uma linha da tabela de Contatos — extraída de `index.tsx` e memoizada
 * (auditoria de performance, 2026-09-05: achado real, medido via
 * `React.Profiler` ao vivo — digitar na busca disparava uma cadeia de até 4
 * re-renders "nested-update" em sequência (efeitos de limpeza de seleção/
 * página), e CADA um recomitava as 50 linhas inteiras da tabela do zero,
 * mesmo quando nenhuma delas mudou de fato — um long task de ~11s no main
 * thread. Sem um componente próprio por linha, React não tem COMO pular uma
 * linha (a JSX inline dentro do `.map()` sempre reconcilia; não existe
 * "linha" enquanto unidade). Com `memo`, uma linha só re-renderiza quando
 * `contato` (ou outra prop) muda de fato — os re-renders "extras" da cadeia
 * de efeitos passam a custar quase nada.
 *
 * Todos os callbacks recebidos (`actions`) e os mapas (`empresaMap`,
 * `empresaOptions`, `responsavelOptions`) precisam ser referências ESTÁVEIS
 * entre renders do pai (ver `index.tsx`, `rowActions`/`useRef`) — senão o
 * `memo` nunca bloqueia nada, porque toda prop "parece" nova a cada render.
 */
export type ContatoRowActions = {
  onToggle: (id: string) => void;
  onSalvarCampo: (
    contatoId: string,
    campo: string,
    patch: Partial<Contato>,
    extra?: { historicoStatusAnterior?: string; empresaId?: string | null },
  ) => void;
  onFiltrarEmpresa: (empresaId: string) => void;
  onFiltrarCargo: (cargo: string | null) => void;
  onMudarStatus: (contato: Contato, novoStatus: string) => void;
  onEdit: (contato: Contato) => void;
  onDelete: (contato: Contato) => void;
};

function ContatoRowImpl({
  contato: c,
  selected,
  isDeleting,
  isAtividadesView,
  empresaMap,
  empresaOptions,
  responsavelOptions,
  salvandoCampoHas,
  proximoContatoSugerido,
  actions,
}: {
  contato: Contato;
  selected: boolean;
  isDeleting: boolean;
  isAtividadesView: boolean;
  empresaMap: Record<string, string>;
  empresaOptions: { value: string; label: string }[];
  responsavelOptions: { value: string; label: string }[];
  salvandoCampoHas: (chave: string) => boolean;
  /** Só relevante em "Atividades de hoje" — null nas demais views. */
  proximoContatoSugerido: { nome: string } | null;
  actions: ContatoRowActions;
}) {
  const vencido = contatoTemFollowupVencido(c);
  const hojeAtividade = contatoTemFollowupHoje(c);
  const descricaoAtividade = !isAtividadesView ? getDescricaoAtividadeContato(c) : null;

  return (
    <TableRow className="group">
      <TableCell>
        <Checkbox
          checked={selected}
          aria-label={`Selecionar ${c.nome}`}
          onCheckedChange={() => actions.onToggle(c.id)}
        />
      </TableCell>
      <TableCell>
        <ContatoNomeLinkedin
          id={c.id}
          nome={c.nome}
          linkedin={c.linkedin}
          observacoes={c.observacoes}
          fonte={c.fonte}
        />
      </TableCell>
      <TableCell className="text-sm">
        <div className="flex items-center gap-1 min-w-0">
          <div className="min-w-0 flex-1 overflow-hidden">
            <InlineSelect
              value={c.empresa_id ?? "none"}
              placeholder="Selecionar"
              options={[{ value: "none", label: "Sem empresa" }, ...empresaOptions]}
              disabled={salvandoCampoHas(`${c.id}:empresa_id`)}
              ariaLabel={`Alterar empresa de ${c.nome}`}
              onSave={(v) =>
                actions.onSalvarCampo(c.id, "empresa_id", { empresa_id: v === "none" ? null : v })
              }
            />
          </div>
          {c.empresa_id && empresaMap[c.empresa_id] && (
            <span className="flex items-center gap-1 shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
              <Link
                to="/empresas/$id"
                params={{ id: c.empresa_id }}
                title={`Abrir ${empresaMap[c.empresa_id]}`}
                aria-label={`Abrir ${empresaMap[c.empresa_id]}`}
                className="text-muted-foreground hover:text-accent shrink-0"
              >
                <ExternalLink className="h-3 w-3" />
              </Link>
              <button
                type="button"
                title={`Filtrar contatos de ${empresaMap[c.empresa_id]}`}
                aria-label={`Filtrar contatos de ${empresaMap[c.empresa_id]}`}
                onClick={(e) => {
                  e.stopPropagation();
                  actions.onFiltrarEmpresa(c.empresa_id!);
                }}
                className="text-muted-foreground hover:text-accent shrink-0"
              >
                <Filter className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="text-sm max-w-60 hidden @[1440px]:table-cell">
        <ClickableCellValue
          title={`${c.cargo} — clique para buscar por este cargo`}
          className="truncate max-w-full"
          onClick={() => actions.onFiltrarCargo(c.cargo)}
        >
          {c.cargo}
        </ClickableCellValue>
        <div className="flex items-center gap-1 min-w-0 text-xs text-muted-foreground -ml-1.5">
          <InlineSelect
            value={c.area ?? ""}
            placeholder="Área"
            options={AREA_OPTIONS}
            disabled={salvandoCampoHas(`${c.id}:area`)}
            ariaLabel={`Alterar área de ${c.nome}`}
            onSave={(v) => actions.onSalvarCampo(c.id, "area", { area: v })}
          />
          <span>·</span>
          <span
            title={
              c.senioridade
                ? undefined
                : "Senioridade sugerida automaticamente a partir do cargo — clique para ajustar"
            }
          >
            <InlineSelect
              value={
                c.senioridade ||
                classificarSenioridadeContato({
                  cargo: c.cargo,
                  areaOriginal: c.area,
                  observacoes: c.observacoes,
                })
              }
              placeholder="Senioridade"
              options={SENIORIDADE_OPTIONS}
              disabled={salvandoCampoHas(`${c.id}:senioridade`)}
              ariaLabel={`Alterar senioridade de ${c.nome}`}
              onSave={(v) => actions.onSalvarCampo(c.id, "senioridade", { senioridade: v })}
            />
          </span>
        </div>
      </TableCell>
      <TableCell className="text-sm hidden @[1480px]:table-cell">
        <InlineMultiSelect
          value={normalizarArrayServicosProduto(c.servicos_produtos)}
          options={SERVICOS_PRODUTOS_CONTATO}
          emptyLabel="Não definido"
          align="start"
          disabled={salvandoCampoHas(`${c.id}:servicos_produtos`)}
          ariaLabel={`Alterar Serviço/Produto de ${c.nome}`}
          onSave={(v) =>
            actions.onSalvarCampo(c.id, "servicos_produtos", {
              servicos_produtos: normalizarArrayServicosProduto(v),
            })
          }
        />
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-1 items-start">
          <InlineBadgeSelect
            value={c.status}
            options={getOpcoesStatusComLegado(c.status)}
            renderBadge={(v) => (
              <StatusBadge value={v} perdaMotivos={v === c.status ? c.perda_motivos : undefined} />
            )}
            disabled={salvandoCampoHas(`${c.id}:status`)}
            ariaLabel={`Alterar status de ${c.nome}`}
            onSave={(v) => actions.onMudarStatus(c, v)}
          />
          <InlineMultiSelect
            value={c.canais_conversa ?? []}
            options={CANAIS_CONVERSA}
            align="start"
            disabled={salvandoCampoHas(`${c.id}:canais_conversa`)}
            ariaLabel={`Alterar canais de conversa de ${c.nome}`}
            onSave={(v) => actions.onSalvarCampo(c.id, "canais_conversa", { canais_conversa: v })}
          />
        </div>
      </TableCell>
      {isAtividadesView && (
        <TableCell className="text-sm max-w-[220px]">
          <div>{getDescricaoAtividadeContato(c)}</div>
          {getTipoAtividadeContato(c) === "verificar_resposta_apresentacao" &&
            contatoTemFollowupVencido(c) &&
            proximoContatoSugerido && (
              <div className="text-xs text-muted-foreground mt-0.5">
                Próximo contato sugerido: {proximoContatoSugerido.nome}
              </div>
            )}
        </TableCell>
      )}
      <TableCell className="hidden @[1200px]:table-cell">
        <InlineBadgeSelect
          value={c.prioridade}
          options={PRIORIDADE_CONTATO}
          renderBadge={(v) => <PriorityBadge value={v} />}
          disabled={salvandoCampoHas(`${c.id}:prioridade`)}
          ariaLabel={`Alterar prioridade de ${c.nome}`}
          onSave={(v) => actions.onSalvarCampo(c.id, "prioridade", { prioridade: v })}
        />
      </TableCell>
      <TableCell className="text-sm hidden @[1000px]:table-cell">
        <InlineSelect
          value={c.responsavel_id ?? "none"}
          options={[{ value: "none", label: "—" }, ...responsavelOptions]}
          disabled={salvandoCampoHas(`${c.id}:responsavel_id`)}
          ariaLabel={`Alterar responsável de ${c.nome}`}
          onSave={(v) =>
            actions.onSalvarCampo(c.id, "responsavel_id", {
              responsavel_id: v === "none" ? null : v,
            })
          }
        />
      </TableCell>
      <TableCell className="text-sm max-w-[220px]">
        {descricaoAtividade !== null && (
          <div
            className={`truncate ${vencido ? "text-destructive" : "text-foreground"}`}
            title={descricaoAtividade}
          >
            {descricaoAtividade}
          </div>
        )}
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <InlineText
            type="date"
            value={c.proximo_followup}
            valueClassName={vencido ? "text-destructive font-medium" : ""}
            disabled={salvandoCampoHas(`${c.id}:proximo_followup`)}
            onSave={(v) =>
              actions.onSalvarCampo(c.id, "proximo_followup", { proximo_followup: v || null })
            }
          />
          {!isAtividadesView && <ActivityBadge vencido={vencido} hoje={hojeAtividade} />}
        </div>
      </TableCell>
      {isAtividadesView && (
        <TableCell className="text-sm">
          <ActivityBadge
            vencido={vencido}
            hoje={hojeAtividade}
            dias={vencido && c.proximo_followup ? diasDeAtraso(c.proximo_followup) : undefined}
          />
        </TableCell>
      )}
      <TableCell>
        <div className="flex justify-end">
          <RowActionsMenu
            label={c.nome}
            onEdit={() => actions.onEdit(c)}
            onDelete={() => actions.onDelete(c)}
            deleteDisabled={isDeleting}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Comparador EXPLÍCITO (nunca o shallow-compare padrão do `memo`).
 *
 * ORIGEM (auditoria de performance, 2026-09-03): o plugin de instrumentação
 * do build antigo envolvia TODO elemento JSX com um `ref` NOVO a cada render, e o
 * shallow-compare padrão do `memo` tratava esse `ref` como só-mais-uma-prop
 * — via que mudou (closure nova toda vez) e NUNCA bloqueava o re-render,
 * anulando a memoização em modo dev mesmo com todas as outras props estáveis.
 *
 * POR QUE CONTINUA (auditoria de saneamento, 2026-09-04): aquele plugin foi
 * REMOVIDO na raiz — o vite.config.ts é próprio e não injeta instrumentação
 * em modo nenhum. O comparador explícito, porém, não era só um contorno: ele
 * declara literalmente de quais props esta linha depende. Isso a torna imune a
 * QUALQUER prop injetada por ferramenta futura (mesma classe de bug) e,
 * principalmente, torna a condição de re-render legível e testável — numa
 * tabela de até 4.3k linhas, é a diferença entre memoização que funciona e
 * memoização que só parece funcionar. Comparar `Object.keys`/spread reabriria
 * exatamente o buraco original.
 */
export const ContatoRow = memo(
  ContatoRowImpl,
  (prev, next) =>
    prev.contato === next.contato &&
    prev.selected === next.selected &&
    prev.isDeleting === next.isDeleting &&
    prev.isAtividadesView === next.isAtividadesView &&
    prev.empresaMap === next.empresaMap &&
    prev.empresaOptions === next.empresaOptions &&
    prev.responsavelOptions === next.responsavelOptions &&
    prev.salvandoCampoHas === next.salvandoCampoHas &&
    prev.proximoContatoSugerido === next.proximoContatoSugerido &&
    prev.actions === next.actions,
);

import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AREAS,
  FONTES,
  SEGMENTOS,
  SENIORIDADES,
  SERVICOS_PRODUTOS_CONTATO,
  STATUS_NEGOCIO,
  ETAPAS_FUNIL,
} from "@/lib/crm/constants";
import { STATUS_ABORDAGEM_OFICIAIS } from "@/lib/crm/situacao";
import {
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  DIAS_CADENCIA_PRIMEIRA_MENSAGEM,
} from "@/lib/crm/atividades";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/configuracoes")({ component: OrientacoesPage });

/**
 * Reformulada em 2026-09-10 (2ª rodada) — a versão anterior manteve 7 abas,
 * incluindo Visão Geral, Segurança e Administração; decisão de produto
 * explícita reduziu a página a só quatro áreas (Processo Comercial,
 * Cadências, Dados/Classificações, Ferramentas de Apoio) e removeu o
 * restante. Página virou contínua (sem Tabs) — com só quatro seções curtas,
 * rolar é mais simples que clicar. O CRUD de Responsáveis/Tags que morava na
 * antiga aba "Administração" foi para a rota própria `/administracao`
 * (link no rodapé do menu lateral), por não ser conteúdo de orientação.
 */

/** Vocabulários cujo dono é o código (`constants.ts`) — mostrados só como referência de consulta. */
const TAXONOMIAS_CANONICAS = [
  { titulo: "Segmentos", legenda: "Setor da empresa", valores: [...SEGMENTOS] },
  { titulo: "Áreas", legenda: "Cargo/função do contato", valores: [...AREAS] },
  { titulo: "Senioridade", legenda: "Nível hierárquico", valores: [...SENIORIDADES] },
  {
    titulo: "Serviços/Produtos",
    legenda: "Interesse do contato",
    valores: [...SERVICOS_PRODUTOS_CONTATO],
  },
  { titulo: "Fontes", legenda: "Origem do contato", valores: [...FONTES] },
];

/**
 * Cadência de contato — os prazos REAIS de `src/lib/crm/atividades.ts`, lidos
 * das constantes (nunca números repetidos aqui). Read-only de propósito:
 * transformar isto em configuração dinâmica moveria regra de negócio para o
 * banco sem necessidade e permitiria quebrar a régua que o CRM inteiro usa.
 */
const CADENCIAS = [
  {
    origem: "Convite enviado",
    prazo: DIAS_1A_VERIFICACAO_ACEITE,
    acao: "1ª verificação de aceite do convite",
  },
  {
    origem: "Não aceitou",
    prazo: DIAS_2A_VERIFICACAO_ACEITE,
    acao: "2ª e última verificação de aceite",
  },
  {
    origem: "Conectado",
    prazo: DIAS_CADENCIA_PRIMEIRA_MENSAGEM,
    acao: "Enviar a primeira mensagem (abordagem)",
  },
  {
    origem: "Em agendamento",
    prazo: DIAS_CADENCIA_AGENDAMENTO,
    acao: "Verificar confirmação da agenda",
  },
];

/** Descrição curta e operacional de cada etapa do funil de Contato — tom de "o que fazer agora", nunca definição técnica. Etapas terminais (Perdido/Ganho) ficam fora daqui, tratadas à parte. */
const DESCRICAO_ETAPA_CONTATO: Record<string, string> = {
  "Não conectado": "Ainda não houve conexão com esse contato.",
  "Convite enviado": "Convite de conexão enviado — acompanhe o aceite pela cadência.",
  Conectado: "O convite foi aceito e o contato está pronto para a abordagem.",
  "Em nutrição": "Acompanhamento mais leve — envie conteúdo quando fizer sentido.",
  "Em agendamento": "Há interesse em conversar. Próximo passo: confirmar uma data.",
  Agendado: "Reunião marcada com o contato.",
  "Em proposta": "Proposta comercial enviada, aguardando decisão.",
};
const DESCRICAO_TERMINAL_CONTATO: Record<string, string> = {
  Perdido: "Prospecção encerrada sem avanço.",
  Ganho: "Contato fechado — vira cliente.",
};

function OrientacoesPage() {
  return (
    <PageShell>
      <PageHeader title="Orientações" description="Como usar o MineOps CRM no dia a dia." />

      <div className="space-y-10">
        <section aria-labelledby="processo-titulo" className="space-y-3">
          <SectionHeading
            id="processo-titulo"
            titulo="Processo comercial"
            texto="Veja como um contato avança e o que fazer em cada etapa."
          />
          <FluxoEtapasContato />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <FluxoCard
              titulo="Oportunidades"
              descricaoGeral="Existe a partir de uma reunião marcada — já é concreta, não mais prospecção inicial."
              etapas={[...ETAPAS_FUNIL]}
              terminais={["Ganho", "Perdido"]}
            />
            <FluxoCard
              titulo="Negócios"
              descricaoGeral="Representa uma venda fechada: contrato, licença ou pós-venda."
              etapas={[...STATUS_NEGOCIO]}
              terminais={["Encerrado"]}
              nota="Uma Oportunidade Ganha pode originar um Negócio, mas são registros separados."
            />
          </div>
        </section>

        <section aria-labelledby="cadencias-titulo" className="space-y-3">
          <SectionHeading
            id="cadencias-titulo"
            titulo="Cadências"
            texto="Veja quando realizar o próximo acompanhamento em cada etapa."
          />
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y text-left text-muted-foreground">
                      <th className="p-3 font-medium">A partir de</th>
                      <th className="p-3 font-medium">Prazo</th>
                      <th className="p-3 font-medium">Próxima ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CADENCIAS.map((c) => (
                      <tr key={c.origem} className="border-b last:border-0">
                        <td className="p-3 font-medium">{c.origem}</td>
                        <td className="p-3 tabular-nums">
                          +{c.prazo} {c.prazo === 1 ? "dia" : "dias"}
                        </td>
                        <td className="p-3 text-muted-foreground">{c.acao}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          <RegraCard
            titulo="Sem retorno na 2ª verificação"
            texto="Decida se mantém o contato em acompanhamento ou encerra a prospecção."
          />
        </section>

        <section aria-labelledby="dados-titulo" className="space-y-3">
          <SectionHeading id="dados-titulo" titulo="Dados e classificações" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <OrientacaoBloco
              situacao="Classificação por cargo"
              orientacao="A área do contato é definida automaticamente a partir do cargo informado."
            />
            <OrientacaoBloco
              situacao="Possíveis duplicidades"
              orientacao="Revise registros semelhantes antes de consolidá-los."
              link={{ to: "/duplicados", label: "Revisar duplicados" }}
            />
          </div>
          <div className="rounded-lg border px-4 py-3 space-y-4">
            <p className="text-sm font-medium">Classificações de referência</p>
            {TAXONOMIAS_CANONICAS.map((t) => (
              <div key={t.titulo}>
                <p className="text-xs text-muted-foreground">
                  {t.titulo} · {t.legenda}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {t.valores.map((v) => (
                    <Badge key={v} variant="outline">
                      {v}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="ferramentas-titulo" className="space-y-3">
          <SectionHeading
            id="ferramentas-titulo"
            titulo="Ferramentas de apoio"
            texto="Extensões do LinkedIn que apoiam a prospecção."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <FerramentaBloco
              nome="LinkedIn Profile Extension"
              quando="Em perfis individuais"
              papel="Use para consultar e atualizar contatos no CRM."
            />
            <FerramentaBloco
              nome="LinkedIn Scr Extension"
              quando="Em páginas de empresas"
              papel="Use para extrair listas de pessoas para triagem e importação."
            />
          </div>
        </section>
      </div>
    </PageShell>
  );
}

// ---------------------------------------------------------------------------
// Componentes de apresentação desta tela. Locais de propósito: só esta tela
// os usa, e extrair para `src/components` criaria abstração compartilhada
// sem um segundo consumidor real.
// ---------------------------------------------------------------------------

/** Título de seção leve — sem card/borda, só hierarquia tipográfica. */
function SectionHeading({ id, titulo, texto }: { id: string; titulo: string; texto?: string }) {
  return (
    <div>
      <h2 id={id} className="text-lg font-semibold">
        {titulo}
      </h2>
      {texto && <p className="text-sm text-muted-foreground mt-0.5">{texto}</p>}
    </div>
  );
}

/**
 * Funil de Contato com etapa clicável — clicar numa etapa mostra a explicação
 * dela abaixo (primeira etapa selecionada por padrão, nunca uma explicação
 * escondida por completo). Terminais (Perdido/Ganho) ficam separados do fluxo
 * ativo, mesma distinção que o domínio faz.
 */
function FluxoEtapasContato() {
  const ativas = STATUS_ABORDAGEM_OFICIAIS.filter((e) => !(e in DESCRICAO_TERMINAL_CONTATO));
  const [selecionada, setSelecionada] = useState<string>(ativas[0]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Contatos — prospecção</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-center gap-1.5">
          {ativas.map((e, i) => (
            <span key={e} className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelecionada(e)}
                aria-pressed={selecionada === e}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  selecionada === e
                    ? "border-accent bg-accent/10 text-accent"
                    : "text-foreground hover:bg-muted",
                )}
              >
                {e}
              </button>
              {i < ativas.length - 1 && (
                <span aria-hidden="true" className="text-muted-foreground text-xs">
                  →
                </span>
              )}
            </span>
          ))}
        </div>
        <p className="text-sm text-muted-foreground mt-3 pt-3 border-t leading-relaxed">
          <span className="font-medium text-foreground">{selecionada}: </span>
          {DESCRICAO_ETAPA_CONTATO[selecionada]}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          <span className="text-xs text-muted-foreground">Desfechos:</span>
          {Object.keys(DESCRICAO_TERMINAL_CONTATO).map((e) => (
            <Badge
              key={e}
              variant="secondary"
              className="font-normal"
              title={DESCRICAO_TERMINAL_CONTATO[e]}
            >
              {e}
            </Badge>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Sequência de etapas de um processo, somente leitura. Os desfechos
 * (`terminais`) aparecem separados do fluxo ativo — é a diferença que o
 * domínio faz e que a tela não pode apagar.
 */
function FluxoCard({
  titulo,
  descricaoGeral,
  etapas,
  terminais,
  nota,
}: {
  titulo: string;
  descricaoGeral?: string;
  etapas: string[];
  terminais: string[];
  nota?: string;
}) {
  const ativas = etapas.filter((e) => !terminais.includes(e));
  const fechadas = etapas.filter((e) => terminais.includes(e));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{titulo}</CardTitle>
      </CardHeader>
      <CardContent>
        {descricaoGeral && (
          <p className="text-sm text-muted-foreground mb-3 leading-relaxed">{descricaoGeral}</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {ativas.map((e, i) => (
            <span key={e} className="flex items-center gap-1.5">
              <Badge variant="outline" className="font-normal">
                {e}
              </Badge>
              {i < ativas.length - 1 && (
                <span aria-hidden="true" className="text-muted-foreground text-xs">
                  →
                </span>
              )}
            </span>
          ))}
        </div>
        {fechadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mt-3">
            <span className="text-xs text-muted-foreground">Desfechos:</span>
            {fechadas.map((e) => (
              <Badge key={e} variant="secondary" className="font-normal">
                {e}
              </Badge>
            ))}
          </div>
        )}
        {nota && <p className="text-xs text-muted-foreground mt-3 leading-relaxed">{nota}</p>}
      </CardContent>
    </Card>
  );
}

/** Regra real do CRM, exibida para orientação. Não é configuração editável. */
function RegraCard({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-lg border px-4 py-3">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{texto}</p>
    </div>
  );
}

/**
 * Orientação contextual "situação → o que fazer" — formato pedido para as
 * regras que ganham mais clareza como instrução direta do que como card de
 * texto solto.
 */
function OrientacaoBloco({
  situacao,
  orientacao,
  link,
}: {
  situacao: string;
  orientacao: string;
  link?: { to: string; label: string };
}) {
  return (
    <div className="rounded-lg border px-4 py-3">
      <p className="text-sm font-medium">{situacao}</p>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{orientacao}</p>
      {link && (
        <Button asChild variant="link" size="sm" className="h-auto p-0 mt-1.5 text-xs">
          <Link to={link.to}>{link.label} →</Link>
        </Button>
      )}
    </div>
  );
}

/** Bloco compacto de ferramenta de apoio — sem detalhe de implementação (nunca menciona Supabase, service worker, Native Messaging ou token). */
function FerramentaBloco({ nome, quando, papel }: { nome: string; quando: string; papel: string }) {
  return (
    <div className="rounded-lg border px-4 py-3">
      <p className="text-sm font-medium">{nome}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{quando}</p>
      <p className="text-sm mt-1.5">{papel}</p>
    </div>
  );
}

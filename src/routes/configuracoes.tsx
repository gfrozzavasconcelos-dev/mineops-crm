import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidarCacheResponsaveis } from "@/lib/crm/cacheKeys";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus, Trash2, Building2, Users, MessageSquare, Target, Briefcase } from "lucide-react";
import { isValidEmail, mensagemErroAmigavel } from "@/lib/crm/format";
import { useResponsaveisCompletos } from "@/hooks/useResponsaveis";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/configuracoes")({ component: OrientacoesPage });

type Responsavel = { id: string; nome: string; email: string | null; ativo: boolean };
type ConfigItem = { id: string; tipo: string; valor: string };

/**
 * Listas EDITÁVEIS aqui — só as que não têm dono no código.
 *
 * Correção de 2026-09-05: esta tela oferecia também "Segmentos", "Áreas" e
 * "Fontes de contato" como listas livres em `config_listas`, mas NENHUM fluxo
 * do CRM lê essa tabela — cadastro de empresa, cadastro de contato, filtros,
 * extensão e BI usam as constantes de `src/lib/crm/constants.ts`. O resultado
 * era uma tela que parecia governar o vocabulário e não governava nada.
 * Essas três passaram a ser exibidas como referência somente leitura, direto
 * da constante — sem capacidade de divergir. Nenhuma linha de
 * `config_listas` foi apagada; as antigas só deixaram de ser editáveis.
 */
const TIPOS = [{ key: "tag", label: "Tags" }];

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
 * Renomeada de "Configurações" para "Orientações" em 2026-09-10 — a página
 * deixou de ser um painel de administração/config e passou a ser uma central
 * de orientação de uso ("como opero o CRM?"), com a administração real
 * (Responsáveis, Tags) reduzida a uma seção secundária no final. Rota
 * (`/configuracoes`) e nome do arquivo preservados de propósito — nada no
 * código depende do texto do título, e trocar a URL só criaria um link morto
 * sem ganho real (ver auditoria desta tarefa).
 */
const SECOES = [
  { id: "geral", rotulo: "Visão geral" },
  { id: "processo", rotulo: "Processo comercial" },
  { id: "cadencias", rotulo: "Cadências" },
  { id: "contatos-empresas", rotulo: "Contatos e empresas" },
  { id: "integracoes", rotulo: "Integrações" },
  { id: "seguranca", rotulo: "Segurança e acesso" },
  { id: "administracao", rotulo: "Administração" },
] as const;
type SecaoId = (typeof SECOES)[number]["id"];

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
  Conectado: "Aceitou a conexão. Próximo passo: enviar a primeira mensagem.",
  "Em nutrição":
    "Acompanhamento mais leve, sem cadência automática — envie conteúdo quando fizer sentido.",
  "Em agendamento": "Há interesse em conversar. Próximo passo: confirmar uma data.",
  Agendado: "Reunião marcada com o contato.",
  "Em proposta": "Proposta comercial enviada, aguardando decisão.",
};
const DESCRICAO_TERMINAL_CONTATO: Record<string, string> = {
  Perdido: "Prospecção encerrada sem avanço.",
  Ganho: "Contato fechado — vira cliente.",
};

function OrientacoesPage() {
  const qc = useQueryClient();
  // Lança em erro (não descarta silenciosamente) — sem isso, uma falha de rede/RLS
  // ficava indistinguível de "nenhum responsável cadastrado" (achado da auditoria
  // de estabilidade).
  const {
    data: responsaveis = [],
    isLoading: responsaveisLoading,
    isError: responsaveisError,
  } = useResponsaveisCompletos();
  const {
    data: configs = [],
    isLoading: configsLoading,
    isError: configsError,
  } = useQuery({
    queryKey: ["config_listas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("config_listas")
        .select("id,tipo,valor")
        .order("ordem");
      if (error) throw error;
      return data as ConfigItem[];
    },
  });

  const [secao, setSecao] = useState<SecaoId>("geral");
  const [novoResp, setNovoResp] = useState({ nome: "", email: "" });
  const [respToDelete, setRespToDelete] = useState<Responsavel | null>(null);
  const [configToDelete, setConfigToDelete] = useState<{
    item: ConfigItem;
    tipoLabel: string;
  } | null>(null);

  function invalidarResponsaveis() {
    // Conjunto único: até 2026-09-04 faltava ["importar","responsaveis"], que é
    // a lista com que /importar resolve o responsável pelo primeiro nome — um
    // responsável criado aqui não era encontrado lá até o cache expirar.
    invalidarCacheResponsaveis(qc);
  }

  const addResp = useMutation({
    mutationFn: async () => {
      const nome = novoResp.nome.trim();
      const email = novoResp.email.trim();
      if (!nome) throw new Error("Nome obrigatório");
      if (email && !isValidEmail(email)) throw new Error("E-mail em formato inválido");
      const { error } = await supabase.from("responsaveis").insert({ nome, email: email || null });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarResponsaveis();
      setNovoResp({ nome: "", email: "" });
      toast.success("Adicionado");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });
  const delResp = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("responsaveis").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarResponsaveis();
      toast.success("Responsável removido");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });

  const addConfig = useMutation({
    mutationFn: async ({ tipo, valor }: { tipo: string; valor: string }) => {
      if (!valor.trim()) throw new Error("Digite um valor antes de adicionar.");
      const { error } = await supabase.from("config_listas").insert({ tipo, valor });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config_listas"] }),
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });
  const delConfig = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("config_listas").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["config_listas"] });
      toast.success("Removido");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });

  return (
    <PageShell>
      <PageHeader
        title="Orientações"
        description="Como usar o MineOps CRM no dia a dia: processo comercial, cadências, dados e integrações."
      />

      {/* Navegação interna — Tabs do próprio design system (mesmo componente de
          Indicadores Comerciais). Uma implementação só serve desktop e mobile:
          a lista quebra linha em telas estreitas, sem rota nova por seção. */}
      <Tabs value={secao} onValueChange={(v) => setSecao(v as SecaoId)} className="mb-4">
        <TabsList variant="primary" className="flex-wrap">
          {SECOES.map((sec) => (
            <TabsTrigger key={sec.id} variant="primary" value={sec.id}>
              {sec.rotulo}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {secao === "geral" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="O que é o MineOps CRM"
            texto="Organiza a prospecção comercial do SIMUL8 em quatro entidades independentes — Empresa, Contato, Oportunidade e Negócio — do primeiro contato até o fechamento."
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Do primeiro contato ao fechamento</CardTitle>
            </CardHeader>
            <CardContent>
              <FluxoEntidades />
              <p className="text-xs text-muted-foreground mt-3 leading-relaxed">
                Oportunidade e Negócio são registros separados: uma Oportunidade ganha pode originar
                um Negócio, mas nenhum dado é fundido automaticamente.
              </p>
            </CardContent>
          </Card>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ResumoTile rotulo="Responsáveis comerciais" valor={responsaveis.length} />
            <ResumoTile
              rotulo="Etapas do funil de contato"
              valor={STATUS_ABORDAGEM_OFICIAIS.length}
            />
            <ResumoTile rotulo="Regras de acompanhamento" valor={CADENCIAS.length} />
          </div>
        </div>
      )}

      {secao === "processo" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Como um contato avança"
            texto="Veja o que cada etapa significa e qual é o próximo passo esperado."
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
              descricaoGeral="Representa uma venda já fechada: contrato, licença ou gestão pós-venda."
              etapas={[...STATUS_NEGOCIO]}
              terminais={["Encerrado"]}
              nota="Uma Oportunidade Ganha pode originar um Negócio — são registros separados, nenhum dado é fundido automaticamente."
            />
          </div>
        </div>
      )}

      {secao === "cadencias" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Quando acompanhar"
            texto="Veja quando acompanhar cada etapa do contato — os prazos abaixo vêm da mesma regra usada pelas Atividades e pelo Dashboard."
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
            texto="O contato entra em 'Verificações sem aceite', fora da cadência automática — decidir o próximo passo (manter ou encerrar) continua sendo seu."
          />
        </div>
      )}

      {secao === "contatos-empresas" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Contatos e empresas"
            texto="Contato e Empresa são registros independentes — um contato pode existir sem empresa vinculada."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <OrientacaoBloco
              situacao="Contato sem empresa"
              orientacao="Continua válido e pode ser usado normalmente — nenhum vínculo é obrigatório."
            />
            <OrientacaoBloco
              situacao="Empresa não encontrada"
              orientacao="Não associe por suposição. Confirme antes de vincular um contato a uma empresa diferente da sugerida."
            />
            <OrientacaoBloco
              situacao="Classificação por cargo"
              orientacao="A área do contato é definida automaticamente a partir do cargo informado."
            />
            <OrientacaoBloco
              situacao="Possíveis duplicidades"
              orientacao="Revise registros semelhantes antes de considerá-los o mesmo contato ou empresa."
              link={{ to: "/duplicados", label: "Revisar duplicados" }}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Classificações de referência</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {TAXONOMIAS_CANONICAS.map((t) => (
                <div key={t.titulo}>
                  <p className="text-sm font-medium">
                    {t.titulo}{" "}
                    <span className="text-muted-foreground font-normal">· {t.legenda}</span>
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
              <p className="text-xs text-muted-foreground leading-relaxed">
                Listas padronizadas, usadas em cadastros, filtros e indicadores. Para incluir ou
                remover um valor, solicite a alteração ao time técnico.
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {secao === "integracoes" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Ferramentas de apoio"
            texto="Extensões que apoiam a prospecção no LinkedIn. O envio de convites e mensagens é sempre feito por você."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <IntegracaoCard
              nome="LinkedIn Profile Extension"
              quando="Ao visitar o perfil de uma pessoa"
              papel="Consulte e atualize o contato direto do perfil dele no LinkedIn."
              nota="Na primeira vez, faça login numa janela dedicada para automatizar a extração de dados."
            />
            <IntegracaoCard
              nome="LinkedIn Scr Extension"
              quando="Ao explorar uma empresa"
              papel="Extraia a lista de pessoas dessa empresa para apoiar a triagem e a importação."
            />
          </div>
        </div>
      )}

      {secao === "seguranca" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Acesso e proteção"
            texto="Resumo simples de como o acesso ao CRM e às integrações é protegido."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <RegraCard
              titulo="Acesso individual"
              texto="Use sua própria conta para acessar o CRM e as integrações."
            />
            <RegraCard
              titulo="Credenciais administrativas"
              texto="Nunca são usadas dentro das extensões do LinkedIn."
            />
            <RegraCard
              titulo="Login no LinkedIn"
              texto="Sempre feito por você — nunca de forma automática."
            />
            <RegraCard titulo="Convites e mensagens" texto="Só são enviados por uma ação sua." />
          </div>
        </div>
      )}

      {secao === "administracao" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Administração"
            texto="Ações administrativas do CRM — pessoas, tags e atalhos para as ferramentas de dados."
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Atalhos</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/importar">Importar contatos</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/duplicados">Revisar duplicados</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/indicadores-comerciais">Indicadores comerciais</Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Responsáveis comerciais</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground mb-3">
                Pessoas que podem ser atribuídas como responsáveis por contatos, oportunidades e
                tarefas. Ao remover alguém, o histórico dos registros anteriores é mantido.
              </p>
              <div className="flex flex-wrap gap-2 mb-3">
                {responsaveis.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center gap-2 border rounded-md px-3 py-1.5 text-sm"
                  >
                    <span>{r.nome}</span>
                    {r.email && <span className="text-xs text-muted-foreground">{r.email}</span>}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      aria-label={`Remover ${r.nome}`}
                      onClick={() => setRespToDelete(r)}
                    >
                      <Trash2 className="h-3 w-3 text-destructive" />
                    </Button>
                  </div>
                ))}
                {responsaveisLoading && (
                  <span className="text-sm text-muted-foreground">Carregando…</span>
                )}
                {!responsaveisLoading && responsaveisError && (
                  <span className="text-sm text-destructive">
                    Erro ao carregar responsáveis — tente atualizar a página.
                  </span>
                )}
                {!responsaveisLoading && !responsaveisError && responsaveis.length === 0 && (
                  <span className="text-sm text-muted-foreground">Nenhum responsável</span>
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  aria-label="Nome do responsável"
                  placeholder="Nome"
                  value={novoResp.nome}
                  onChange={(e) => setNovoResp({ ...novoResp, nome: e.target.value })}
                />
                <Input
                  aria-label="E-mail do responsável"
                  placeholder="E-mail (opcional)"
                  value={novoResp.email}
                  onChange={(e) => setNovoResp({ ...novoResp, email: e.target.value })}
                />
                <Button disabled={addResp.isPending} onClick={() => addResp.mutate()}>
                  <Plus className="h-4 w-4 mr-1" />
                  Adicionar
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TIPOS.map((t) => (
              <ConfigListCard
                key={t.key}
                title={t.label}
                items={configs.filter((c) => c.tipo === t.key)}
                isLoading={configsLoading}
                hasError={configsError}
                isAdding={addConfig.isPending && addConfig.variables?.tipo === t.key}
                onAdd={(v, onSuccess) => addConfig.mutate({ tipo: t.key, valor: v }, { onSuccess })}
                onDel={(item) => setConfigToDelete({ item, tipoLabel: t.label })}
              />
            ))}
          </div>
        </div>
      )}

      <AlertDialog
        open={!!respToDelete}
        onOpenChange={(o) => {
          if (!o) setRespToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover responsável?</AlertDialogTitle>
            <AlertDialogDescription>
              {respToDelete
                ? `"${respToDelete.nome}" será removido da lista de responsáveis comerciais.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delResp.isPending}
              onClick={() => {
                if (respToDelete)
                  delResp.mutate(respToDelete.id, { onSuccess: () => setRespToDelete(null) });
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!configToDelete}
        onOpenChange={(o) => {
          if (!o) setConfigToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover item da lista?</AlertDialogTitle>
            <AlertDialogDescription>
              {configToDelete
                ? `"${configToDelete.item.valor}" será removido de ${configToDelete.tipoLabel}.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delConfig.isPending}
              onClick={() => {
                if (configToDelete)
                  delConfig.mutate(configToDelete.item.id, {
                    onSuccess: () => setConfigToDelete(null),
                  });
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function ConfigListCard({
  title,
  items,
  isLoading,
  hasError,
  isAdding,
  onAdd,
  onDel,
}: {
  title: string;
  items: ConfigItem[];
  isLoading?: boolean;
  hasError?: boolean;
  isAdding?: boolean;
  onAdd: (v: string, onSuccess: () => void) => void;
  onDel: (item: ConfigItem) => void;
}) {
  const [v, setV] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {items.map((i) => (
            <Badge key={i.id} variant="outline" className="gap-1">
              {i.valor}
              <button
                className="ml-1 text-destructive/70 hover:text-destructive"
                aria-label={`Remover ${i.valor}`}
                onClick={() => onDel(i)}
              >
                ×
              </button>
            </Badge>
          ))}
          {isLoading && <span className="text-xs text-muted-foreground">Carregando…</span>}
          {!isLoading && hasError && (
            <span className="text-xs text-destructive">
              Erro ao carregar — tente atualizar a página.
            </span>
          )}
          {!isLoading && !hasError && items.length === 0 && (
            <span className="text-xs text-muted-foreground">Nenhum item cadastrado ainda.</span>
          )}
        </div>
        <div className="flex gap-2">
          <Input
            aria-label={`Novo valor de ${title}`}
            placeholder="Novo valor"
            value={v}
            onChange={(e) => setV(e.target.value)}
            disabled={isAdding}
          />
          <Button
            aria-label="Adicionar item"
            disabled={isAdding}
            onClick={() => {
              // Só limpa o input no onSuccess (achado da auditoria global) — antes
              // limpava no mesmo clique, perdendo o texto digitado se a mutation falhasse.
              const valor = v.trim();
              if (valor) onAdd(valor, () => setV(""));
            }}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Componentes de apresentação desta tela. Locais de propósito: só esta tela
// os usa, e extrair para `src/components` criaria abstração compartilhada
// sem um segundo consumidor real.
// ---------------------------------------------------------------------------

/** Nota curta de contexto no topo de uma seção. Explica a ideia central, não decora. */
function SecaoInfo({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-lg border bg-muted/40 px-4 py-3">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{texto}</p>
    </div>
  );
}

/** Número real já disponível em memória — nunca dispara consulta nova. */
function ResumoTile({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="rounded-lg border px-4 py-3">
      <div className="text-2xl font-semibold tabular-nums leading-none">{valor}</div>
      <div className="text-xs text-muted-foreground mt-1.5">{rotulo}</div>
    </div>
  );
}

/**
 * Fluxo visual Empresa → Contato → Abordagem → Oportunidade → Negócio —
 * mesmos ícones já usados pelo menu lateral para cada entidade (AppSidebar:
 * Building2/Empresas, Users/Contatos, MessageSquare/Interações, Target/
 * Oportunidades, Briefcase/Negócios), para a mesma entidade nunca ter dois
 * símbolos diferentes no produto. "Abordagem" não é uma entidade própria do
 * schema — representa a cadência de convite/conexão/mensagens entre Contato
 * e Oportunidade, por isso reaproveita o ícone de Interações.
 */
function FluxoEntidades() {
  const passos: { icone: typeof Building2; nome: string; legenda: string }[] = [
    { icone: Building2, nome: "Empresa", legenda: "Organização-alvo, independente do contato." },
    {
      icone: Users,
      nome: "Contato",
      legenda: "Pessoa que você aborda — com ou sem empresa vinculada.",
    },
    {
      icone: MessageSquare,
      nome: "Abordagem",
      legenda: "Cadência de convite, conexão e mensagens.",
    },
    { icone: Target, nome: "Oportunidade", legenda: "Reunião marcada em diante — já é concreta." },
    { icone: Briefcase, nome: "Negócio", legenda: "Venda fechada — contrato, licença, pós-venda." },
  ];
  return (
    <div className="flex flex-wrap items-stretch gap-2">
      {passos.map((p, i) => (
        <div key={p.nome} className="flex items-stretch gap-2 flex-1 min-w-[150px]">
          <div className="flex-1 rounded-lg border px-3 py-2.5">
            <p.icone className="h-4 w-4 text-accent mb-1.5" aria-hidden="true" />
            <p className="text-sm font-medium">{p.nome}</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{p.legenda}</p>
          </div>
          {i < passos.length - 1 && (
            <span
              aria-hidden="true"
              className="hidden sm:flex items-center text-muted-foreground text-sm shrink-0"
            >
              →
            </span>
          )}
        </div>
      ))}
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
 * texto solto (ex.: "Contato sem empresa", "Empresa não encontrada").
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

/**
 * Integração existente e para que ela serve — formato compacto (ícone/nome +
 * quando usar + papel), sem detalhe de implementação (nunca menciona
 * Supabase, service worker, Native Messaging ou token). Sem indicador de
 * status: mostrar "conectado/desconectado" exigiria uma verificação que não
 * existe hoje, e um selo que não reflete a realidade é pior que nenhum.
 */
function IntegracaoCard({
  nome,
  quando,
  papel,
  nota,
}: {
  nome: string;
  quando: string;
  papel: string;
  nota?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{nome}</CardTitle>
        <p className="text-xs text-muted-foreground">{quando}</p>
      </CardHeader>
      <CardContent>
        <p className="text-sm">{papel}</p>
        {nota && <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{nota}</p>}
      </CardContent>
    </Card>
  );
}

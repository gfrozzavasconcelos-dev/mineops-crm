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
import { Plus, Trash2 } from "lucide-react";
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

export const Route = createFileRoute("/configuracoes")({ component: ConfigPage });

type Responsavel = { id: string; nome: string; email: string | null; ativo: boolean };
type ConfigItem = { id: string; tipo: string; valor: string };

/**
 * Listas EDITÁVEIS aqui — só as que não têm dono no código.
 *
 * Correção de 2026-09-05: esta tela oferecia também "Segmentos", "Áreas" e
 * "Fontes de contato" como listas livres em `config_listas`, mas NENHUM fluxo
 * do CRM lê essa tabela — cadastro de empresa, cadastro de contato, filtros,
 * extensão e BI usam as constantes de `src/lib/crm/constants.ts`. O resultado
 * era uma tela que parecia governar o vocabulário e não governava nada: o que
 * fosse digitado aqui não aparecia em lugar nenhum, e o que existisse em
 * `constants.ts` não aparecia aqui. Foi assim que "Farmácia" passou a existir
 * em `config_listas` enquanto o CRM inteiro usava "Indústria Farmacêutica".
 *
 * Essas três passaram a ser exibidas como TAXONOMIAS CANÔNICAS, somente
 * leitura, direto da constante — sem capacidade de divergir. Nenhuma linha de
 * `config_listas` foi apagada; as antigas só deixaram de ser editáveis.
 */
const TIPOS = [{ key: "tag", label: "Tags" }];

/**
 * Vocabulários cujo dono é o código (`src/lib/crm/constants.ts`), exibidos
 * aqui só para consulta. Adicionar/remover valor é mudança de código — é o que
 * garante que o mesmo termo valha em cadastro, filtro, BI e extensão.
 */
const TAXONOMIAS_CANONICAS = [
  { titulo: "Segmentos (setor da empresa)", valores: [...SEGMENTOS] },
  { titulo: "Áreas (cargo/função do contato)", valores: [...AREAS] },
  { titulo: "Senioridade (nível hierárquico)", valores: [...SENIORIDADES] },
  { titulo: "Serviços/Produtos de interesse", valores: [...SERVICOS_PRODUTOS_CONTATO] },
  { titulo: "Fontes de contato", valores: [...FONTES] },
];

/**
 * Seções da área administrativa. Só existe seção com conteúdo REAL — nenhuma
 * foi criada para a tela parecer maior. "Geral" é orientação/atalho, não uma
 * lista de preferências fictícias: o CRM hoje não tem preferências de
 * timezone/idioma/aparência persistidas, e inventá-las criaria configuração
 * sem efeito.
 */
const SECOES = [
  { id: "geral", rotulo: "Geral" },
  { id: "usuarios", rotulo: "Usuários e responsáveis" },
  { id: "processo", rotulo: "Processo comercial" },
  { id: "cadencias", rotulo: "Cadências" },
  { id: "taxonomias", rotulo: "Taxonomias" },
  { id: "dados", rotulo: "Dados e importação" },
  { id: "integracoes", rotulo: "Integrações" },
  { id: "seguranca", rotulo: "Segurança" },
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
    acao: "2ª verificação de aceite",
  },
  {
    origem: "Conectado",
    prazo: DIAS_CADENCIA_PRIMEIRA_MENSAGEM,
    acao: "Cobrar a primeira mensagem (abordagem)",
  },
  {
    origem: "Em agendamento",
    prazo: DIAS_CADENCIA_AGENDAMENTO,
    acao: "Verificar confirmação da agenda",
  },
];

function ConfigPage() {
  const qc = useQueryClient();
  // Lança em erro (não descarta silenciosamente) — sem isso, uma falha de rede/RLS
  // ficava indistinguível de "nenhum responsável cadastrado" (achado da auditoria
  // de estabilidade).
  // Chave própria (não "responsaveis") — esta tela busca select("*") (precisa de
  // email/ativo para a administração), enquanto ~12 outras telas usam
  // select("id,nome") sob a chave "responsaveis" para popular dropdown. Chave
  // compartilhada com formatos diferentes arriscava servir um shape errado do
  // cache (achado desta auditoria). As mutations abaixo invalidam as DUAS
  // chaves, para que um responsável novo/removido aqui também atualize os
  // dropdowns das outras telas.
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
      // Mesmo valor trimado usado na validação e na gravação — sem isso, um
      // e-mail digitado com espaço nas pontas passava na checagem (que
      // validava a versão trimada) mas era salvo com o espaço (achado da
      // revisão desta auditoria); e um valor só de espaços seria salvo como
      // string não vazia em vez de tratado como campo ausente (`|| null`
      // só descarta string literalmente vazia).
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
        title="Configurações"
        description="Administração do CRM: pessoas, processo comercial, classificações, dados e integrações."
      />

      {/* Navegação interna — Tabs do próprio design system (mesmo componente de
          Indicadores Comerciais). Uma implementação só serve desktop e mobile:
          a lista quebra linha em telas estreitas, sem rota nova por seção nem
          router próprio para uma tela de administração. */}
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
            titulo="Visão geral"
            texto="Aqui você administra as pessoas e as listas do CRM. As demais seções apresentam o processo comercial, as classificações e as integrações em uso."
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <ResumoTile rotulo="Responsáveis comerciais" valor={responsaveis.length} />
            <ResumoTile
              rotulo="Etapas do funil de contato"
              valor={STATUS_ABORDAGEM_OFICIAIS.length}
            />
            <ResumoTile rotulo="Classificações padronizadas" valor={TAXONOMIAS_CANONICAS.length} />
            <ResumoTile rotulo="Regras de acompanhamento" valor={CADENCIAS.length} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ferramentas administrativas</CardTitle>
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
        </div>
      )}

      {secao === "usuarios" && (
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
      )}

      {secao === "processo" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Etapas do processo"
            texto="Sequências padronizadas utilizadas nos processos comerciais do CRM. Esta seção é apenas para consulta."
          />
          <FluxoCard
            titulo="Contatos — prospecção"
            etapas={[...STATUS_ABORDAGEM_OFICIAIS]}
            terminais={["Perdido", "Ganho"]}
            nota="Perdido e Ganho são desfechos do processo e ficam fora do funil ativo."
          />
          <FluxoCard
            titulo="Oportunidades"
            etapas={[...ETAPAS_FUNIL]}
            terminais={["Ganho", "Perdido"]}
          />
          <FluxoCard titulo="Negócios" etapas={[...STATUS_NEGOCIO]} terminais={["Encerrado"]} />
        </div>
      )}

      {secao === "cadencias" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cadência de contato</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <p className="text-xs text-muted-foreground px-6 pb-3">
              Intervalos de acompanhamento aplicados a partir da entrada em cada etapa. Esta seção é
              apenas para consulta.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y text-left text-muted-foreground">
                    <th className="p-3 font-medium">Origem</th>
                    <th className="p-3 font-medium">Prazo</th>
                    <th className="p-3 font-medium">Ação</th>
                    <th className="p-3 font-medium">Situação</th>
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
                      <td className="p-3">
                        <Badge variant="outline">Ativa</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {secao === "taxonomias" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Classificações padronizadas"
            texto="Listas utilizadas para organizar e segmentar as informações do CRM. Tags pode ser editada aqui; as demais são padronizadas."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TAXONOMIAS_CANONICAS.map((t) => (
              <TaxonomiaCanonicaCard key={t.titulo} titulo={t.titulo} valores={t.valores} />
            ))}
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

      {secao === "dados" && (
        <div className="space-y-4">
          <RegraCard
            titulo="Classificação de área e função"
            texto="O CRM utiliza as informações do contato para aplicar a classificação padronizada de área e função."
          />
          <RegraCard
            titulo="Informações originais"
            texto="Os dados originais importados são mantidos como referência durante a classificação."
          />
          <RegraCard
            titulo="Revisão de duplicidades"
            texto="Possíveis registros duplicados são identificados para revisão antes da consolidação."
          />
          <RegraCard
            titulo="Integridade das informações"
            texto="Datas, responsáveis e vínculos são registrados somente quando há informação disponível."
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ferramentas</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/importar">Importar contatos</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/duplicados">Revisar duplicados</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {secao === "integracoes" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Integrações disponíveis"
            texto="Ferramentas que apoiam a captação e a atualização de contatos. O envio de convites e mensagens é sempre feito por você."
          />
          <IntegracaoCard
            nome="LinkedIn Profile Extension"
            papel="Auxilia no registro e na atualização de contatos a partir de perfis individuais do LinkedIn."
          />
          <IntegracaoCard
            nome="LinkedIn Scr Extension"
            papel="Extrai listas de perfis para apoiar a triagem e a importação de contatos."
          />
          <IntegracaoCard
            nome="linkedin-worker"
            papel="Executa localmente tarefas de apoio à extração de informações do LinkedIn."
            nota="Utiliza um navegador dedicado, no qual você faz o login do LinkedIn."
          />
        </div>
      )}

      {secao === "seguranca" && (
        <div className="space-y-4">
          <SecaoInfo
            titulo="Proteções em uso"
            texto="Resumo das proteções aplicadas ao acesso e às informações do CRM."
          />
          <RegraCard
            titulo="Acesso protegido"
            texto="O acesso ao CRM e às suas informações exige autenticação."
          />
          <RegraCard
            titulo="Proteção de credenciais"
            texto="Credenciais sensíveis são mantidas protegidas e separadas da interface do usuário."
          />
          <RegraCard
            titulo="Autenticação nas integrações"
            texto="As integrações utilizam a sua própria sessão. O login e as verificações de segurança continuam sendo feitos por você."
          />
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

/**
 * Card somente leitura de uma taxonomia canônica. Sem input e sem "×": a única
 * forma de mudar o vocabulário é mudar `constants.ts`, e é isso que a legenda
 * diz ao usuário — em vez de oferecer um campo que não faz nada.
 */
function TaxonomiaCanonicaCard({ titulo, valores }: { titulo: string; valores: string[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{titulo}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {valores.map((v) => (
            <Badge key={v} variant="outline">
              {v}
            </Badge>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Lista padronizada, utilizada em cadastros, filtros e indicadores. Para incluir ou remover
          um valor, solicite a alteração ao time técnico.
        </p>
      </CardContent>
    </Card>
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
// Componentes de apresentação desta tela. Locais de propósito: só a área
// administrativa os usa, e extrair para `src/components` criaria abstração
// compartilhada sem um segundo consumidor real.
// ---------------------------------------------------------------------------

/** Nota curta de contexto no topo de uma seção. Explica a regra, não decora. */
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
 * Sequência de etapas de um processo, somente leitura. Os desfechos
 * (`terminais`) aparecem separados do fluxo ativo — é a diferença que o
 * domínio faz e que a tela não pode apagar.
 */
function FluxoCard({
  titulo,
  etapas,
  terminais,
  nota,
}: {
  titulo: string;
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

/** Regra real do CRM, exibida para governança. Não é configuração. */
function RegraCard({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-lg border px-4 py-3">
      <p className="text-sm font-medium">{titulo}</p>
      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{texto}</p>
    </div>
  );
}

/**
 * Integração existente e para que ela serve. `nota` é opcional e só aparece
 * quando há algo que afeta o uso (ex.: precisar estar logado no LinkedIn).
 *
 * Sem indicador de status: mostrar "conectado/desconectado" exigiria uma
 * verificação que não existe hoje, e um selo verde que não reflete a realidade
 * é pior do que nenhum.
 */
function IntegracaoCard({ nome, papel, nota }: { nome: string; papel: string; nota?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{nome}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm">{papel}</p>
        {nota && <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{nota}</p>}
      </CardContent>
    </Card>
  );
}

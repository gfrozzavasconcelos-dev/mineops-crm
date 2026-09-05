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
import { AREAS, FONTES, SEGMENTOS } from "@/lib/crm/constants";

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
  { titulo: "Fontes de contato", valores: [...FONTES] },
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
        description="Responsáveis comerciais, listas auxiliares e taxonomia."
      />

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Responsáveis comerciais</CardTitle>
        </CardHeader>
        <CardContent>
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
          Lista oficial do sistema, usada em cadastro, filtros, indicadores e extensão. É definida
          no código para valer igual em todos eles — para incluir ou remover um valor, peça a
          alteração ao time técnico.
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

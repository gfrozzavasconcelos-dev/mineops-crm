import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { isValidEmail, mensagemErroAmigavel } from "@/lib/crm/format";

export const Route = createFileRoute("/configuracoes")({ component: ConfigPage });

type Responsavel = { id: string; nome: string; email: string | null; ativo: boolean };
type ConfigItem = { id: string; tipo: string; valor: string };

const TIPOS = [
  { key: "segmento", label: "Segmentos" },
  { key: "area", label: "Áreas" },
  { key: "fonte", label: "Fontes de contato" },
  { key: "tag", label: "Tags" },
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
  const { data: responsaveis = [], isError: responsaveisError } = useQuery({
    queryKey: ["responsaveis-admin"],
    queryFn: async () => {
      const { data, error } = await supabase.from("responsaveis").select("*").order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });
  const { data: configs = [], isError: configsError } = useQuery({
    queryKey: ["config_listas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("config_listas").select("*").order("ordem");
      if (error) throw error;
      return data as ConfigItem[];
    },
  });

  const [novoResp, setNovoResp] = useState({ nome: "", email: "" });
  const [respToDelete, setRespToDelete] = useState<Responsavel | null>(null);
  const [configToDelete, setConfigToDelete] = useState<{ item: ConfigItem; tipoLabel: string } | null>(null);

  function invalidarResponsaveis() {
    qc.invalidateQueries({ queryKey: ["responsaveis-admin"] });
    qc.invalidateQueries({ queryKey: ["responsaveis"] });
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
    onSuccess: () => { invalidarResponsaveis(); setNovoResp({ nome: "", email: "" }); toast.success("Adicionado"); },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });
  const delResp = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("responsaveis").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { invalidarResponsaveis(); toast.success("Responsável removido"); },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });

  const addConfig = useMutation({
    mutationFn: async ({ tipo, valor }: { tipo: string; valor: string }) => {
      if (!valor.trim()) throw new Error("Vazio");
      const { error } = await supabase.from("config_listas").insert({ tipo, valor });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config_listas"] }),
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });
  const delConfig = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("config_listas").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["config_listas"] }); toast.success("Removido"); },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e)),
  });

  return (
    <PageShell>
      <PageHeader title="Configurações" description="Responsáveis comerciais, listas auxiliares e taxonomia." />

      <Card className="mb-4">
        <CardHeader><CardTitle className="text-base">Responsáveis comerciais</CardTitle></CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2 mb-3">
            {responsaveis.map((r) => (
              <div key={r.id} className="flex items-center gap-2 border rounded-md px-3 py-1.5 text-sm">
                <span>{r.nome}</span>
                {r.email && <span className="text-xs text-muted-foreground">{r.email}</span>}
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setRespToDelete(r)}><Trash2 className="h-3 w-3 text-destructive" /></Button>
              </div>
            ))}
            {responsaveisError && <span className="text-sm text-destructive">Erro ao carregar responsáveis — tente atualizar a página.</span>}
            {!responsaveisError && responsaveis.length === 0 && <span className="text-sm text-muted-foreground">Nenhum responsável</span>}
          </div>
          <div className="flex gap-2">
            <Input placeholder="Nome" value={novoResp.nome} onChange={(e) => setNovoResp({ ...novoResp, nome: e.target.value })} />
            <Input placeholder="E-mail (opcional)" value={novoResp.email} onChange={(e) => setNovoResp({ ...novoResp, email: e.target.value })} />
            <Button onClick={() => addResp.mutate()}><Plus className="h-4 w-4 mr-1" />Adicionar</Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {TIPOS.map((t) => (
          <ConfigListCard
            key={t.key}
            title={t.label}
            items={configs.filter((c) => c.tipo === t.key)}
            hasError={configsError}
            onAdd={(v) => addConfig.mutate({ tipo: t.key, valor: v })}
            onDel={(item) => setConfigToDelete({ item, tipoLabel: t.label })}
          />
        ))}
      </div>

      <AlertDialog open={!!respToDelete} onOpenChange={(o) => { if (!o) setRespToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover responsável?</AlertDialogTitle>
            <AlertDialogDescription>
              {respToDelete ? `"${respToDelete.nome}" será removido da lista de responsáveis comerciais.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delResp.isPending}
              onClick={() => { if (respToDelete) delResp.mutate(respToDelete.id); setRespToDelete(null); }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!configToDelete} onOpenChange={(o) => { if (!o) setConfigToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover item da lista?</AlertDialogTitle>
            <AlertDialogDescription>
              {configToDelete ? `"${configToDelete.item.valor}" será removido de ${configToDelete.tipoLabel}.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delConfig.isPending}
              onClick={() => { if (configToDelete) delConfig.mutate(configToDelete.item.id); setConfigToDelete(null); }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function ConfigListCard({ title, items, hasError, onAdd, onDel }: {
  title: string; items: ConfigItem[]; hasError?: boolean; onAdd: (v: string) => void; onDel: (item: ConfigItem) => void;
}) {
  const [v, setV] = useState("");
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {items.map((i) => (
            <Badge key={i.id} variant="outline" className="gap-1">
              {i.valor}
              <button className="ml-1 text-destructive/70 hover:text-destructive" onClick={() => onDel(i)}>×</button>
            </Badge>
          ))}
          {hasError && <span className="text-xs text-destructive">Erro ao carregar — tente atualizar a página.</span>}
          {!hasError && items.length === 0 && <span className="text-xs text-muted-foreground">Vazio</span>}
        </div>
        <div className="flex gap-2">
          <Input placeholder="Novo valor" value={v} onChange={(e) => setV(e.target.value)} />
          <Button onClick={() => { if (v.trim()) { onAdd(v.trim()); setV(""); } }}><Plus className="h-4 w-4" /></Button>
        </div>
      </CardContent>
    </Card>
  );
}

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATUS_NEGOCIO, TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { MOTIVOS_PERDA, MOTIVO_PERDA_LABEL } from "@/lib/crm/situacao";
import { PRAZO_OPORTUNIDADES_DISPONIVEL } from "@/lib/crm/schemaFlags";
import type { NegocioForm, Empresa, Responsavel } from "./index";

/**
 * Formulário de criação/edição de negócio — extraído de negocios/index.tsx
 * (auditoria F-08) para reduzir o tamanho daquele arquivo.
 *
 * Rodada 4: a lista de contatos para vincular não vem mais de um array com a
 * base inteira (~2.866 contatos) filtrado no cliente — é buscada no servidor,
 * já restrita à empresa selecionada (achado da Parte 1/7 da auditoria).
 */
export function NegocioDialog({
  value, onChange, empresas, responsaveis, onSubmit, saving,
}: {
  value: NegocioForm | null;
  onChange: (v: NegocioForm | null) => void;
  empresas: Empresa[];
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  const empresaId = value?.empresa_id ?? null;
  const {
    data: contatosDaEmpresa = [],
    isLoading: carregandoContatos,
    isError: erroContatos,
  } = useQuery({
    queryKey: ["negocio-dialog-contatos-empresa", empresaId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome")
        .eq("empresa_id", empresaId as string)
        .order("nome")
        .limit(200);
      if (error) throw error;
      return data as { id: string; nome: string }[];
    },
    enabled: !!empresaId,
  });

  if (!value) return null;
  const set = (k: keyof NegocioForm, v: unknown) => onChange({ ...value, [k]: v });
  const contatoIds = value.contatoIds ?? [];
  const toggleContato = (id: string) => {
    const next = contatoIds.includes(id) ? contatoIds.filter((c) => c !== id) : [...contatoIds, id];
    set("contatoIds", next);
  };

  return (
    <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar negócio" : "Novo negócio"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label>Nome do negócio *</Label><Input value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} /></div>
        <div>
          <Label>Empresa</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Proposta em preparação"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_NEGOCIO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="col-span-2">
          <Label>Contatos envolvidos</Label>
          <div className="border rounded-md p-2 max-h-32 overflow-y-auto space-y-1">
            {!empresaId && <div className="text-xs text-muted-foreground">Selecione uma empresa para ver os contatos disponíveis.</div>}
            {empresaId && carregandoContatos && <div className="text-xs text-muted-foreground">Carregando contatos…</div>}
            {empresaId && !carregandoContatos && erroContatos && (
              <div className="text-xs text-destructive">
                Erro ao carregar contatos desta empresa — tente reabrir o formulário.
              </div>
            )}
            {empresaId && !carregandoContatos && !erroContatos && contatosDaEmpresa.length === 0 && <div className="text-xs text-muted-foreground">Nenhum contato cadastrado para esta empresa.</div>}
            {contatosDaEmpresa.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={contatoIds.includes(c.id)} onCheckedChange={() => toggleContato(c.id)} />
                {c.nome}
              </label>
            ))}
          </div>
        </div>
        <div>
          <Label>Tipo de venda</Label>
          <Select value={value.tipo_venda ?? ""} onValueChange={(v) => set("tipo_venda", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{TIPO_VENDA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Tipo de licença/plano</Label><Input value={value.tipo_licenca ?? ""} onChange={(e) => set("tipo_licenca", e.target.value)} /></div>
        <div><Label>Quantidade de licenças</Label><Input type="number" min={0} value={value.quantidade_licencas ?? ""} onChange={(e) => set("quantidade_licencas", e.target.value ? Number(e.target.value) : null)} /></div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label>Período contratado</Label>
            <Select value={value.periodo_contratado ?? ""} onValueChange={(v) => set("periodo_contratado", v)}>
              <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
              <SelectContent>{PERIODO_CONTRATADO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="w-28">
            <Label>Duração (meses)</Label>
            <Input type="number" min={0} value={value.duracao_meses ?? ""} onChange={(e) => set("duracao_meses", e.target.value ? Number(e.target.value) : null)} />
          </div>
        </div>
        <div><Label>Valor por licença</Label><Input type="number" min={0} value={value.valor_licenca ?? ""} onChange={(e) => set("valor_licenca", e.target.value ? Number(e.target.value) : null)} /></div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Label>Valor total da proposta</Label>
            <Input type="number" min={0} value={value.valor_total ?? ""} onChange={(e) => set("valor_total", e.target.value ? Number(e.target.value) : null)} />
          </div>
          <div className="w-24">
            <Label>Moeda</Label>
            <Select value={value.moeda ?? "BRL"} onValueChange={(v) => set("moeda", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{MOEDAS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div><Label>Probabilidade de fechamento (%)</Label><Input type="number" min={0} max={100} value={value.probabilidade ?? ""} onChange={(e) => set("probabilidade", e.target.value ? Number(e.target.value) : null)} /></div>
        <div>
          <Label>Responsável comercial</Label>
          <Select value={value.responsavel_id ?? "none"} onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem responsável</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div><Label>Data de envio da proposta</Label><Input type="date" value={value.data_envio_proposta ?? ""} onChange={(e) => set("data_envio_proposta", e.target.value || null)} /></div>
        <div><Label>Previsão de fechamento</Label><Input type="date" value={value.data_prevista_fechamento ?? ""} onChange={(e) => set("data_prevista_fechamento", e.target.value || null)} /></div>
        <div>
          <Label>Próximo follow-up</Label>
          <Input type="date" value={value.proximo_followup ?? ""} onChange={(e) => set("proximo_followup", e.target.value || null)} />
          <p className="text-xs text-muted-foreground mt-1">A data da próxima ação define quando este negócio aparecerá em Atividades de hoje ou Atividades atrasadas.</p>
        </div>
        <div><Label>Link da proposta</Label><Input value={value.link_proposta ?? ""} onChange={(e) => set("link_proposta", e.target.value)} placeholder="https://…" /></div>
        {/* Próxima ação/Prioridade — migration 20260713110000 aplicada em
            2026-07-14. proximo_followup (acima) já era real desde antes — nunca
            duplicado nem teve sua semântica alterada. Guardados por
            PRAZO_OPORTUNIDADES_DISPONIVEL mesmo assim (defensivo). */}
        {PRAZO_OPORTUNIDADES_DISPONIVEL && (
          <>
            <div className="col-span-2"><Label>Próxima ação</Label><Input value={value.proxima_acao ?? ""} onChange={(e) => set("proxima_acao", e.target.value)} /></div>
            <div>
              <Label>Prioridade</Label>
              <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{PRIORIDADE_EMPRESA.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </>
        )}
        <div className="col-span-2 flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_suporte} onCheckedChange={(c) => set("inclui_suporte", !!c)} /> Inclui suporte
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_treinamento} onCheckedChange={(c) => set("inclui_treinamento", !!c)} /> Inclui treinamento
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={!!value.inclui_consultoria} onCheckedChange={(c) => set("inclui_consultoria", !!c)} /> Inclui consultoria/modelagem
          </label>
        </div>
        {value.status === "Perdida" && (
          <div className="col-span-2 space-y-2">
            <div>
              <Label>Motivo da perda *</Label>
              <div className="space-y-1.5 mt-1">
                {MOTIVOS_PERDA.map((m) => {
                  const marcados = value.perda_motivos ?? [];
                  return (
                    <label key={m} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={marcados.includes(m)}
                        onCheckedChange={() =>
                          set("perda_motivos", marcados.includes(m) ? marcados.filter((x) => x !== m) : [...marcados, m])
                        }
                      />
                      {MOTIVO_PERDA_LABEL[m]}
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <Label>Observação (opcional)</Label>
              <Input value={value.motivo_perda ?? ""} onChange={(e) => set("motivo_perda", e.target.value)} />
            </div>
          </div>
        )}
        <div className="col-span-2"><Label>Observações</Label><Textarea rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormSection, FormSectionDivider } from "@/components/FormSection";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TIPO_VENDA, PERIODO_CONTRATADO, MOEDAS, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { getOpcoesStatusNegocioComLegado } from "@/lib/crm/negocios";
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
  value,
  onChange,
  empresas,
  responsaveis,
  onSubmit,
  saving,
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

  const contatoIds = value?.contatoIds ?? [];

  // Empresa trocada (ou removida): descarta da seleção os contatos que não
  // pertencem mais à empresa atual — mesmo bug real já corrigido em
  // tarefas.tsx (ContatosEnvolvidosField); antes, `contatoIds` de uma empresa
  // anterior ficava escondido da UI (só mostra `contatosDaEmpresa` da empresa
  // atual) mas continuava sendo gravado ao salvar, vinculando o negócio a
  // contatos de uma empresa que não é mais a sua.
  useEffect(() => {
    if (!value || carregandoContatos) return;
    if (!empresaId) {
      if (contatoIds.length > 0) {
        onChange({ ...value, contatoIds: [] });
        toast.info("Contatos envolvidos removidos: nenhuma empresa selecionada.");
      }
      return;
    }
    const idsValidos = new Set(contatosDaEmpresa.map((c) => c.id));
    const mantidos = contatoIds.filter((id) => idsValidos.has(id));
    if (mantidos.length !== contatoIds.length) {
      onChange({ ...value, contatoIds: mantidos });
      toast.info(
        `${contatoIds.length - mantidos.length} contato(s) removido(s): não pertencem à empresa selecionada.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId, contatosDaEmpresa, carregandoContatos]);

  if (!value) return null;
  const set = (k: keyof NegocioForm, v: unknown) => onChange({ ...value, [k]: v });
  const toggleContato = (id: string) => {
    const next = contatoIds.includes(id) ? contatoIds.filter((c) => c !== id) : [...contatoIds, id];
    set("contatoIds", next);
  };

  return (
    <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{value.id ? "Editar negócio" : "Novo negócio"}</DialogTitle>
      </DialogHeader>
      <div className="space-y-5">
        <FormSection title="Identificação">
          <div className="col-span-2">
            <Label htmlFor="negocio-nome">Nome do negócio *</Label>
            <Input
              id="negocio-nome"
              value={value.nome ?? ""}
              onChange={(e) => set("nome", e.target.value)}
            />
          </div>
          <div>
            <Label id="negocio-empresa-label">Empresa</Label>
            <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
              <SelectTrigger aria-labelledby="negocio-empresa-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="negocio-status-label">Status</Label>
            <Select value={value.status ?? "Ativo"} onValueChange={(v) => set("status", v)}>
              <SelectTrigger aria-labelledby="negocio-status-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {getOpcoesStatusNegocioComLegado(value.status).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label id="negocio-contatos-label">Contatos envolvidos</Label>
            <div
              role="group"
              aria-labelledby="negocio-contatos-label"
              className="border border-border rounded-md p-2 max-h-32 overflow-y-auto space-y-1"
            >
              {!empresaId && (
                <div className="text-xs text-muted-foreground">
                  Selecione uma empresa para ver os contatos disponíveis.
                </div>
              )}
              {empresaId && carregandoContatos && (
                <div className="text-xs text-muted-foreground">Carregando contatos…</div>
              )}
              {empresaId && !carregandoContatos && erroContatos && (
                <div className="text-xs text-destructive">
                  Erro ao carregar contatos desta empresa — tente reabrir o formulário.
                </div>
              )}
              {empresaId &&
                !carregandoContatos &&
                !erroContatos &&
                contatosDaEmpresa.length === 0 && (
                  <div className="text-xs text-muted-foreground">
                    Nenhum contato cadastrado para esta empresa.
                  </div>
                )}
              {contatosDaEmpresa.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={contatoIds.includes(c.id)}
                    onCheckedChange={() => toggleContato(c.id)}
                  />
                  {c.nome}
                </label>
              ))}
            </div>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Contratação">
          <div>
            <Label id="negocio-tipo-venda-label">Tipo de venda</Label>
            <Select value={value.tipo_venda ?? ""} onValueChange={(v) => set("tipo_venda", v)}>
              <SelectTrigger aria-labelledby="negocio-tipo-venda-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {TIPO_VENDA.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="negocio-tipo-licenca">Tipo de licença/plano</Label>
            <Input
              id="negocio-tipo-licenca"
              value={value.tipo_licenca ?? ""}
              onChange={(e) => set("tipo_licenca", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="negocio-qtd-licencas">Quantidade de licenças</Label>
            <Input
              id="negocio-qtd-licencas"
              type="number"
              min={0}
              value={value.quantidade_licencas ?? ""}
              onChange={(e) =>
                set("quantidade_licencas", e.target.value ? Number(e.target.value) : null)
              }
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label id="negocio-periodo-label">Período contratado</Label>
              <Select
                value={value.periodo_contratado ?? ""}
                onValueChange={(v) => set("periodo_contratado", v)}
              >
                <SelectTrigger aria-labelledby="negocio-periodo-label">
                  <SelectValue placeholder="Selecionar" />
                </SelectTrigger>
                <SelectContent>
                  {PERIODO_CONTRATADO.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-28">
              <Label htmlFor="negocio-duracao">Duração (meses)</Label>
              <Input
                id="negocio-duracao"
                type="number"
                min={0}
                value={value.duracao_meses ?? ""}
                onChange={(e) =>
                  set("duracao_meses", e.target.value ? Number(e.target.value) : null)
                }
              />
            </div>
          </div>
          <div>
            <Label htmlFor="negocio-valor-licenca">Valor por licença</Label>
            <Input
              id="negocio-valor-licenca"
              type="number"
              min={0}
              value={value.valor_licenca ?? ""}
              onChange={(e) => set("valor_licenca", e.target.value ? Number(e.target.value) : null)}
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label htmlFor="negocio-valor-total">Valor total da proposta</Label>
              <Input
                id="negocio-valor-total"
                type="number"
                min={0}
                value={value.valor_total ?? ""}
                onChange={(e) => set("valor_total", e.target.value ? Number(e.target.value) : null)}
              />
            </div>
            <div className="w-24">
              <Label id="negocio-moeda-label">Moeda</Label>
              <Select value={value.moeda ?? "BRL"} onValueChange={(v) => set("moeda", v)}>
                <SelectTrigger aria-labelledby="negocio-moeda-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MOEDAS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="col-span-2 flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={!!value.inclui_suporte}
                onCheckedChange={(c) => set("inclui_suporte", !!c)}
              />{" "}
              Inclui suporte
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={!!value.inclui_treinamento}
                onCheckedChange={(c) => set("inclui_treinamento", !!c)}
              />{" "}
              Inclui treinamento
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={!!value.inclui_consultoria}
                onCheckedChange={(c) => set("inclui_consultoria", !!c)}
              />{" "}
              Inclui consultoria/modelagem
            </label>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Pós-venda">
          <div>
            <Label id="negocio-responsavel-label">Responsável</Label>
            <Select
              value={value.responsavel_id ?? "none"}
              onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}
            >
              <SelectTrigger aria-labelledby="negocio-responsavel-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem responsável</SelectItem>
                {responsaveis.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="negocio-link-proposta">Link do contrato/proposta</Label>
            <Input
              id="negocio-link-proposta"
              value={value.link_proposta ?? ""}
              onChange={(e) => set("link_proposta", e.target.value)}
              placeholder="https://…"
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="negocio-proximo-followup">Próximo follow-up</Label>
            <Input
              id="negocio-proximo-followup"
              type="date"
              value={value.proximo_followup ?? ""}
              onChange={(e) => set("proximo_followup", e.target.value || null)}
            />
            <p className="text-xs text-muted-foreground mt-1">
              A data da próxima ação define quando este negócio aparecerá em Atividades de hoje ou
              Atividades atrasadas.
            </p>
          </div>
          {/* Próxima ação/Prioridade — migration 20260713110000 aplicada em
              2026-07-14. proximo_followup (acima) já era real desde antes — nunca
              duplicado nem teve sua semântica alterada. Guardados por
              PRAZO_OPORTUNIDADES_DISPONIVEL mesmo assim (defensivo). */}
          {PRAZO_OPORTUNIDADES_DISPONIVEL && (
            <>
              <div className="col-span-2">
                <Label htmlFor="negocio-proxima-acao">Próxima ação</Label>
                <Input
                  id="negocio-proxima-acao"
                  value={value.proxima_acao ?? ""}
                  onChange={(e) => set("proxima_acao", e.target.value)}
                />
              </div>
              <div>
                <Label id="negocio-prioridade-label">Prioridade</Label>
                <Select
                  value={value.prioridade ?? "Média"}
                  onValueChange={(v) => set("prioridade", v)}
                >
                  <SelectTrigger aria-labelledby="negocio-prioridade-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORIDADE_EMPRESA.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Notas" cols={1}>
          <div>
            <Label htmlFor="negocio-observacoes">Observações</Label>
            <Textarea
              id="negocio-observacoes"
              rows={3}
              value={value.observacoes ?? ""}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </div>
        </FormSection>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>
          {saving ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

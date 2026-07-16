import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Wand2 } from "lucide-react";
import {
  AREAS, SENIORIDADES, PRIORIDADE_CONTATO, STATUS_CONTATO, CANAIS, FONTES,
  SERVICOS_PRODUTOS_CONTATO, alternarServicoProduto, normalizarArrayServicosProduto,
} from "@/lib/crm/constants";
import { classificarContato } from "@/lib/crm/classify";
import { inferirAreaPorCargo } from "@/lib/crm/areaClassifier";
import type { Contato, Empresa, Responsavel } from "./index";

/**
 * Formulário de criação/edição de contato — extraído de contatos/index.tsx
 * (auditoria F-08) para reduzir o tamanho daquele arquivo. Nenhuma lógica foi
 * alterada na extração, só o local onde o código vive.
 */
export function ContatoDialog({
  value, onChange, empresas, responsaveis, onSubmit, saving,
}: {
  value: Partial<Contato> | null;
  onChange: (v: Partial<Contato> | null) => void;
  empresas: Empresa[];
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Contato, v: unknown) => onChange({ ...value, [k]: v });
  const sugerir = () => {
    const p = classificarContato(value.cargo ?? "", value.area ?? "");
    onChange({ ...value, prioridade: p });
    toast.info(`Prioridade sugerida: ${p}`);
  };
  const sugerirArea = () => {
    const a = inferirAreaPorCargo(value.cargo ?? "");
    onChange({ ...value, area: a });
    toast.info(`Área sugerida: ${a}`);
  };
  return (
    <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar contato" : "Novo contato"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Nome *</Label><Input value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} /></div>
        <div>
          <Label>Empresa *</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Cargo *</Label>
          <Input
            value={value.cargo ?? ""}
            onChange={(e) => set("cargo", e.target.value)}
            onBlur={() => {
              // Preenchimento automático só como sugestão inicial: só sugere
              // se a Área ainda não tiver sido definida (contato novo, campo
              // ainda vazio) — nunca sobrescreve uma área já escolhida.
              if (!value.area && value.cargo?.trim()) {
                onChange({ ...value, area: inferirAreaPorCargo(value.cargo) });
              }
            }}
          />
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Label>Área</Label>
            <Select value={value.area ?? ""} onValueChange={(v) => set("area", v)}>
              <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
              <SelectContent>{AREAS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={sugerirArea}><Wand2 className="h-4 w-4 mr-1" />Sugerir</Button>
        </div>
        <div>
          <Label>Senioridade</Label>
          <Select value={value.senioridade ?? ""} onValueChange={(v) => set("senioridade", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{SENIORIDADES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Label>Prioridade</Label>
            <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRIORIDADE_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={sugerir}><Wand2 className="h-4 w-4 mr-1" />Sugerir</Button>
        </div>
        <div><Label>LinkedIn</Label><Input value={value.linkedin ?? ""} onChange={(e) => set("linkedin", e.target.value)} /></div>
        <div><Label>E-mail</Label><Input value={value.email ?? ""} onChange={(e) => set("email", e.target.value)} /></div>
        <div><Label>Telefone</Label><Input value={value.telefone ?? ""} onChange={(e) => set("telefone", e.target.value)} /></div>
        <div><Label>País</Label><Input value={value.pais ?? ""} onChange={(e) => set("pais", e.target.value)} /></div>
        <div><Label>Idioma</Label><Input value={value.idioma ?? ""} onChange={(e) => set("idioma", e.target.value)} /></div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Não abordado"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_CONTATO.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Canal principal</Label>
          <Select value={value.canal_principal ?? ""} onValueChange={(v) => set("canal_principal", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{CANAIS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Fonte</Label>
          <Select value={value.fonte ?? ""} onValueChange={(v) => set("fonte", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{FONTES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label id="contato-servico-produto-label">Serviço/Produto</Label>
          <div
            role="group"
            aria-labelledby="contato-servico-produto-label"
            className="flex flex-col gap-1.5 pt-1.5"
          >
            {SERVICOS_PRODUTOS_CONTATO.map((s) => {
              const atuais = normalizarArrayServicosProduto(value.servicos_produtos);
              return (
                <label key={s} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    aria-label={s}
                    checked={atuais.includes(s)}
                    onCheckedChange={() => set("servicos_produtos", alternarServicoProduto(atuais, s))}
                  />
                  {s}
                </label>
              );
            })}
          </div>
        </div>
        <div><Label>1ª abordagem</Label><Input type="date" value={value.data_primeira_abordagem ?? ""} onChange={(e) => set("data_primeira_abordagem", e.target.value || null)} /></div>
        <div><Label>Última interação</Label><Input type="date" value={value.data_ultima_interacao ?? ""} onChange={(e) => set("data_ultima_interacao", e.target.value || null)} /></div>
        <div><Label>Próximo follow-up</Label><Input type="date" value={value.proximo_followup ?? ""} onChange={(e) => set("proximo_followup", e.target.value || null)} /></div>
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
        <div className="col-span-2"><Label>Tags (vírgula)</Label><Input value={(value.tags ?? []).join(", ")} onChange={(e) => set("tags", e.target.value.split(",").map((t) => t.trim()).filter(Boolean))} /></div>
        <div className="col-span-2"><Label>Observações</Label><Textarea rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}

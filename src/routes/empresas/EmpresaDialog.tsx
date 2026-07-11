import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SEGMENTOS, COMMODITIES, STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { isEmpresaNaoMapeada } from "@/lib/crm/situacao";
import type { Empresa, Responsavel } from "./index";

/**
 * Formulário de criação/edição de empresa — extraído de empresas/index.tsx
 * (auditoria F-08) para reduzir o tamanho daquele arquivo. Nenhuma lógica foi
 * alterada na extração, só o local onde o código vive.
 */
export function EmpresaDialog({
  value, onChange, responsaveis, onSubmit, saving,
}: {
  value: Partial<Empresa> | null;
  onChange: (v: Partial<Empresa> | null) => void;
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Empresa, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{value.id ? "Editar empresa" : "Nova empresa"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <Label>Nome *</Label>
          <Input value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} />
        </div>
        <div><Label>País</Label><Input value={value.pais ?? ""} onChange={(e) => set("pais", e.target.value)} /></div>
        <div><Label>Estado/UF</Label><Input value={value.estado ?? ""} onChange={(e) => set("estado", e.target.value)} /></div>
        <div>
          <Label>Segmento</Label>
          <Select value={value.segmento ?? ""} onValueChange={(v) => set("segmento", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{SEGMENTOS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Commodity</Label>
          <Select value={value.commodity ?? ""} onValueChange={(v) => set("commodity", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{COMMODITIES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Tipo de operação</Label><Input value={value.tipo_operacao ?? ""} onChange={(e) => set("tipo_operacao", e.target.value)} /></div>
        <div>
          <Label>Porte</Label>
          <Select value={value.porte ?? ""} onValueChange={(v) => set("porte", v)}>
            <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{["Pequena","Média","Grande","Multinacional"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label>Website</Label><Input value={value.website ?? ""} onChange={(e) => set("website", e.target.value)} /></div>
        <div><Label>LinkedIn</Label><Input value={value.linkedin ?? ""} onChange={(e) => set("linkedin", e.target.value)} /></div>
        <div>
          <Label>Status</Label>
          <Select value={value.status ?? "Não iniciada"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Prioridade</Label>
          <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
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
        <div className="flex items-center gap-2 pt-6">
          <Checkbox
            id="empresa-mapeada"
            checked={!isEmpresaNaoMapeada(value)}
            onCheckedChange={(c) => set("mapeada", !!c)}
          />
          <Label htmlFor="empresa-mapeada" className="cursor-pointer">Mapeada</Label>
        </div>
        <div className="col-span-2">
          <Label>Observações</Label>
          <Textarea rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}

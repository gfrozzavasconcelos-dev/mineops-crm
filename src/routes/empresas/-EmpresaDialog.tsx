import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SEGMENTOS, STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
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
          <Label htmlFor="empresa-nome">Nome *</Label>
          <Input id="empresa-nome" value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} />
        </div>
        <div><Label htmlFor="empresa-pais">País</Label><Input id="empresa-pais" value={value.pais ?? ""} onChange={(e) => set("pais", e.target.value)} /></div>
        <div><Label htmlFor="empresa-estado">Estado/UF</Label><Input id="empresa-estado" value={value.estado ?? ""} onChange={(e) => set("estado", e.target.value)} /></div>
        <div>
          <Label id="empresa-segmento-label">Segmento</Label>
          <Select value={value.segmento ?? ""} onValueChange={(v) => set("segmento", v)}>
            <SelectTrigger aria-labelledby="empresa-segmento-label"><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{SEGMENTOS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label htmlFor="empresa-tipo-operacao">Tipo de operação</Label><Input id="empresa-tipo-operacao" value={value.tipo_operacao ?? ""} onChange={(e) => set("tipo_operacao", e.target.value)} /></div>
        <div>
          <Label id="empresa-porte-label">Porte</Label>
          <Select value={value.porte ?? ""} onValueChange={(v) => set("porte", v)}>
            <SelectTrigger aria-labelledby="empresa-porte-label"><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{["Pequena","Média","Grande","Multinacional"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label htmlFor="empresa-website">Website</Label><Input id="empresa-website" value={value.website ?? ""} onChange={(e) => set("website", e.target.value)} /></div>
        <div><Label htmlFor="empresa-linkedin">LinkedIn</Label><Input id="empresa-linkedin" value={value.linkedin ?? ""} onChange={(e) => set("linkedin", e.target.value)} /></div>
        <div>
          <Label id="empresa-status-label">Status</Label>
          <Select value={value.status ?? "Não iniciada"} onValueChange={(v) => set("status", v)}>
            <SelectTrigger aria-labelledby="empresa-status-label"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label id="empresa-prioridade-label">Prioridade</Label>
          <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
            <SelectTrigger aria-labelledby="empresa-prioridade-label"><SelectValue /></SelectTrigger>
            <SelectContent>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label id="empresa-responsavel-label">Responsável comercial</Label>
          <Select value={value.responsavel_id ?? "none"} onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}>
            <SelectTrigger aria-labelledby="empresa-responsavel-label"><SelectValue placeholder="Selecionar" /></SelectTrigger>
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
          <Label htmlFor="empresa-observacoes">Observações</Label>
          <Textarea id="empresa-observacoes" rows={3} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </DialogContent>
  );
}

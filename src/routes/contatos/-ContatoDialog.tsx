import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { FormSection, FormSectionDivider } from "@/components/FormSection";
import { toast } from "sonner";
import { Wand2 } from "lucide-react";
import {
  AREAS,
  SENIORIDADES,
  PRIORIDADE_CONTATO,
  CANAIS,
  FONTES,
  SERVICOS_PRODUTOS_CONTATO,
  alternarServicoProduto,
  normalizarArrayServicosProduto,
  getOpcoesStatusComLegado,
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
  value,
  onChange,
  empresas,
  responsaveis,
  onSubmit,
  saving,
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
      <DialogHeader>
        <DialogTitle>{value.id ? "Editar contato" : "Novo contato"}</DialogTitle>
      </DialogHeader>
      <div className="space-y-5">
        <FormSection title="Identificação">
          <div>
            <Label htmlFor="contato-nome">Nome *</Label>
            <Input
              id="contato-nome"
              value={value.nome ?? ""}
              onChange={(e) => set("nome", e.target.value)}
            />
          </div>
          <div>
            <Label id="contato-empresa-label">Empresa *</Label>
            <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
              <SelectTrigger aria-labelledby="contato-empresa-label">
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
          <div className="col-span-2">
            <Label htmlFor="contato-cargo">Cargo *</Label>
            <Input
              id="contato-cargo"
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
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Classificação">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Label id="contato-area-label">Área</Label>
              <Select value={value.area ?? ""} onValueChange={(v) => set("area", v)}>
                <SelectTrigger aria-labelledby="contato-area-label">
                  <SelectValue placeholder="Selecionar" />
                </SelectTrigger>
                <SelectContent>
                  {AREAS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={sugerirArea}>
              <Wand2 className="h-4 w-4 mr-1" />
              Sugerir
            </Button>
          </div>
          <div>
            <Label id="contato-senioridade-label">Senioridade</Label>
            <Select value={value.senioridade ?? ""} onValueChange={(v) => set("senioridade", v)}>
              <SelectTrigger aria-labelledby="contato-senioridade-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {SENIORIDADES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end gap-2 col-span-2">
            <div className="flex-1">
              <Label id="contato-prioridade-label">Prioridade</Label>
              <Select
                value={value.prioridade ?? "Média"}
                onValueChange={(v) => set("prioridade", v)}
              >
                <SelectTrigger aria-labelledby="contato-prioridade-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORIDADE_CONTATO.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={sugerir}>
              <Wand2 className="h-4 w-4 mr-1" />
              Sugerir
            </Button>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Contato">
          <div>
            <Label htmlFor="contato-linkedin">LinkedIn</Label>
            <Input
              id="contato-linkedin"
              value={value.linkedin ?? ""}
              onChange={(e) => set("linkedin", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="contato-email">E-mail</Label>
            <Input
              id="contato-email"
              value={value.email ?? ""}
              onChange={(e) => set("email", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="contato-telefone">Telefone</Label>
            <Input
              id="contato-telefone"
              value={value.telefone ?? ""}
              onChange={(e) => set("telefone", e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="contato-pais">País</Label>
              <Input
                id="contato-pais"
                value={value.pais ?? ""}
                onChange={(e) => set("pais", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="contato-idioma">Idioma</Label>
              <Input
                id="contato-idioma"
                value={value.idioma ?? ""}
                onChange={(e) => set("idioma", e.target.value)}
              />
            </div>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Origem">
          <div>
            <Label id="contato-canal-label">Canal principal</Label>
            <Select
              value={value.canal_principal ?? ""}
              onValueChange={(v) => set("canal_principal", v)}
            >
              <SelectTrigger aria-labelledby="contato-canal-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {CANAIS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="contato-fonte-label">Fonte</Label>
            <Select value={value.fonte ?? ""} onValueChange={(v) => set("fonte", v)}>
              <SelectTrigger aria-labelledby="contato-fonte-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {FONTES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label id="contato-servico-produto-label">Serviço/Produto</Label>
            <div
              role="group"
              aria-labelledby="contato-servico-produto-label"
              className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1.5"
            >
              {SERVICOS_PRODUTOS_CONTATO.map((s) => {
                const atuais = normalizarArrayServicosProduto(value.servicos_produtos);
                return (
                  <label key={s} className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox
                      aria-label={s}
                      checked={atuais.includes(s)}
                      onCheckedChange={() =>
                        set("servicos_produtos", alternarServicoProduto(atuais, s))
                      }
                    />
                    {s}
                  </label>
                );
              })}
            </div>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Jornada">
          <div>
            <Label id="contato-status-label">Status</Label>
            <Select value={value.status ?? "Não conectado"} onValueChange={(v) => set("status", v)}>
              <SelectTrigger aria-labelledby="contato-status-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {getOpcoesStatusComLegado(value.status).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="contato-responsavel-label">Responsável comercial</Label>
            <Select
              value={value.responsavel_id ?? "none"}
              onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}
            >
              <SelectTrigger aria-labelledby="contato-responsavel-label">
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
            <Label htmlFor="contato-1a-abordagem">1ª abordagem</Label>
            <Input
              id="contato-1a-abordagem"
              type="date"
              value={value.data_primeira_abordagem ?? ""}
              onChange={(e) => set("data_primeira_abordagem", e.target.value || null)}
            />
          </div>
          <div>
            <Label htmlFor="contato-ultima-interacao">Última interação</Label>
            <Input
              id="contato-ultima-interacao"
              type="date"
              value={value.data_ultima_interacao ?? ""}
              onChange={(e) => set("data_ultima_interacao", e.target.value || null)}
            />
          </div>
          <div>
            <Label htmlFor="contato-proximo-followup">Próximo follow-up</Label>
            <Input
              id="contato-proximo-followup"
              type="date"
              value={value.proximo_followup ?? ""}
              onChange={(e) => set("proximo_followup", e.target.value || null)}
            />
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Notas" cols={1}>
          <div>
            <Label htmlFor="contato-tags">Tags (vírgula)</Label>
            <Input
              id="contato-tags"
              value={(value.tags ?? []).join(", ")}
              onChange={(e) =>
                set(
                  "tags",
                  e.target.value
                    .split(",")
                    .map((t) => t.trim())
                    .filter(Boolean),
                )
              }
            />
          </div>
          <div>
            <Label htmlFor="contato-observacoes">Observações</Label>
            <Textarea
              id="contato-observacoes"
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

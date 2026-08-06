import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CANAIS } from "@/lib/crm/constants";
import {
  LABEL_ACAO_RAPIDA,
  proximaAcaoSugerida,
  type AcaoRapida,
} from "@/lib/crm/registrarInteracao";
import { useRegistrarInteracao } from "@/hooks/useRegistrarInteracao";

/**
 * Confirmação de uma ação rápida, com a próxima ação já sugerida.
 *
 * Por que existe um diálogo em vez de gravar direto no clique: registrar a
 * interação sem definir o próximo passo recria o problema que o CRM tem hoje —
 * contato com histórico e sem nada agendado. A sugestão vem preenchida, o
 * usuário só confirma; editar ou limpar é escolha dele.
 *
 * O que NÃO acontece aqui:
 *   - canal não vem preenchido (nunca inferido do cadastro);
 *   - prazo não é inventado: fica vazio até alguém digitar;
 *   - próxima ação não é obrigatória — registro histórico pode não ter.
 */
export function RegistrarInteracaoDialog({
  aberto,
  onFechar,
  acao,
  contatoId,
  empresaId,
  nomeContato,
}: {
  aberto: boolean;
  onFechar: () => void;
  acao: AcaoRapida | null;
  contatoId: string;
  empresaId?: string | null;
  nomeContato: string;
}) {
  const { registrarAsync, registrando, responsavelAtual } = useRegistrarInteracao();
  const [proximaAcao, setProximaAcao] = useState("");
  const [prazo, setPrazo] = useState("");
  const [canal, setCanal] = useState<string>("");
  const [resumo, setResumo] = useState("");
  const [data, setData] = useState("");

  // Reabrir com outra ação precisa recarregar a sugestão; sem isto, o diálogo
  // mostraria a sugestão da ação anterior.
  useEffect(() => {
    if (!aberto || !acao) return;
    setProximaAcao(proximaAcaoSugerida(acao) ?? "");
    setPrazo("");
    setCanal("");
    setResumo("");
    setData("");
  }, [aberto, acao]);

  if (!acao) return null;
  const semResponsavel = !responsavelAtual;

  const confirmar = async () => {
    try {
      await registrarAsync({
        contatoId,
        empresaId,
        tipo: acao,
        // Vazio = agora. Preenchido = registro retrospectivo, marcado no resumo.
        data: data ? new Date(data).toISOString() : undefined,
        canal: canal || null,
        resumo: resumo || null,
        proximaAcao: proximaAcao || null,
        proximoFollowup: prazo || null,
      });
      onFechar();
    } catch {
      // O toast de erro vem do hook; o diálogo fica aberto para nova tentativa.
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{LABEL_ACAO_RAPIDA[acao]}</DialogTitle>
          <DialogDescription className="text-xs">
            {nomeContato}
            {responsavelAtual ? ` · registrando como ${responsavelAtual.nome}` : ""}
          </DialogDescription>
        </DialogHeader>

        {semResponsavel ? (
          <p className="text-sm text-destructive">
            Seu usuário não está vinculado a um responsável ativo. Cadastre-o em Configurações antes
            de registrar interações.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ri-proxima" className="text-xs">
                  Próxima ação
                </Label>
                <Input
                  id="ri-proxima"
                  value={proximaAcao}
                  onChange={(e) => setProximaAcao(e.target.value)}
                  placeholder="Opcional"
                  className="h-8 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ri-prazo" className="text-xs">
                  Prazo
                </Label>
                <Input
                  id="ri-prazo"
                  type="date"
                  value={prazo}
                  onChange={(e) => setPrazo(e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ri-canal" className="text-xs">
                  Canal
                </Label>
                <Select value={canal} onValueChange={setCanal}>
                  <SelectTrigger id="ri-canal" className="h-8 text-sm">
                    {/* Sem valor padrão: canal em branco fica NULL no banco. */}
                    <SelectValue placeholder="Não informado" />
                  </SelectTrigger>
                  <SelectContent>
                    {CANAIS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ri-data" className="text-xs">
                  Data (se retroativa)
                </Label>
                <Input
                  id="ri-data"
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  className="h-8 text-sm"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="ri-resumo" className="text-xs">
                Observação
              </Label>
              <Textarea
                id="ri-resumo"
                value={resumo}
                onChange={(e) => setResumo(e.target.value)}
                rows={2}
                className="text-sm"
                placeholder="Opcional"
              />
            </div>

            {data && (
              <p className="text-[11px] text-muted-foreground">
                Data informada manualmente — o registro fica marcado como retroativo.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onFechar} disabled={registrando}>
            Cancelar
          </Button>
          <Button size="sm" onClick={confirmar} disabled={semResponsavel || registrando}>
            {registrando ? "Registrando…" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

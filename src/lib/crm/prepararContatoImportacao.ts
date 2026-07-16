/**
 * Preparação (pura, nunca grava nada) de uma linha de contato vinda de CSV —
 * compartilhada pela importação geral (`/importar`) e pela importação de
 * contatos dentro da página de uma empresa (`empresas/$id.tsx`), para nunca
 * existir uma segunda régua de normalização divergente entre os dois fluxos.
 *
 * Quando `empresaFixa` é informada (fluxo da página da empresa), a coluna
 * "Empresa" do CSV NUNCA resolve nem substitui a empresa de destino — o
 * `empresa_id` da página sempre prevalece; uma divergência só gera aviso.
 */
import { classificarAreaContatoDetalhado, classificarSenioridadeContato, normalizarCanaisConversa } from "./classify";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "./situacao";
import { normalizarServicosProduto } from "./dedupe";

export type LinhaContatoPreparada = {
  linha: number;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresaId: string | null;
  payload: Record<string, unknown> | null;
  motivoInvalido?: string;
  avisoEmpresaDivergente?: string;
  fallbackArea?: boolean;
  senioridadeInferida?: boolean;
  statusNaoReconhecido?: boolean;
  /** Tokens da célula "Serviço/Produto" não reconhecidos (nunca bloqueiam a linha, só entram no aviso do preview). */
  servicosProdutoInvalidos?: string[];
};

export function prepararLinhaContatoCSV(
  r: Record<string, string>,
  linha: number,
  ctx: { empresaIdByName?: Record<string, string>; empresaFixa?: { id: string; nome: string } },
): LinhaContatoPreparada {
  const nome = (r["Nome"] ?? r["nome"] ?? "").trim();
  const empresaCsvNome = (r["Empresa"] ?? r["empresa"] ?? "").trim();
  const linkedin = r["LinkedIn"] ?? r["linkedin"] ?? null;
  const email = r["Email"] ?? r["email"] ?? null;

  let empresaId: string | null = null;
  let avisoEmpresaDivergente: string | undefined;
  if (ctx.empresaFixa) {
    empresaId = ctx.empresaFixa.id;
    if (empresaCsvNome && empresaCsvNome.toLowerCase().trim() !== ctx.empresaFixa.nome.toLowerCase().trim()) {
      avisoEmpresaDivergente = `Empresa "${empresaCsvNome}" no arquivo será substituída por "${ctx.empresaFixa.nome}" (empresa desta página)`;
    }
  } else {
    const chave = empresaCsvNome.toLowerCase().trim();
    empresaId = chave ? ctx.empresaIdByName?.[chave] ?? null : null;
  }

  if (!nome) return { linha, nome, linkedin, email, empresaId, payload: null, motivoInvalido: "Nome vazio" };
  if (!empresaId) {
    return {
      linha, nome, linkedin, email, empresaId, payload: null,
      motivoInvalido: `Empresa "${empresaCsvNome || "—"}" não encontrada`,
    };
  }

  const cargo = r["Cargo"] ?? r["cargo"] ?? "—";
  const areaOriginal = r["Área"] ?? r["Area"] ?? r["area"] ?? null;
  const senioridadeCsv = (r["Senioridade"] ?? "").trim() || null;
  const { area, fallback: fallbackArea } = classificarAreaContatoDetalhado({ cargo, areaOriginal, senioridade: senioridadeCsv });
  const senioridade = senioridadeCsv ?? classificarSenioridadeContato({ cargo, areaOriginal });
  const senioridadeInferida = !senioridadeCsv;
  const statusRaw = r["Status abordagem"] ?? r["Status"] ?? r["status"] ?? "";
  const status = normalizarStatusAbordagem(statusRaw);
  const statusNaoReconhecido = !!statusRaw.trim() && !isStatusAbordagemReconhecido(statusRaw);
  const canaisConversaRaw = r["Canais de conversa"] ?? r["Canais"] ?? r["canais_conversa"] ?? "";
  const canais_conversa = normalizarCanaisConversa(canaisConversaRaw);
  const observacoes = r["Observações"] ?? r["Observacoes"] ?? r["observacoes"] ?? null;
  const servicoProdutoRaw = r["Serviço/Produto"] ?? r["Servico/Produto"] ?? r["servico_produto"] ?? null;
  const { valores: servicos_produtos, invalidos: servicosProdutoInvalidos } = normalizarServicosProduto(servicoProdutoRaw);

  const payload: Record<string, unknown> = {
    nome, cargo, empresa_id: empresaId, area, senioridade,
    linkedin, email, telefone: r["Telefone"] ?? null,
    status, prioridade: r["Prioridade"] ?? "Média",
    canal_principal: r["Canal"] ?? null, fonte: r["Fonte"] ?? "LinkedIn",
    canais_conversa, observacoes, servicos_produtos,
  };

  return {
    linha, nome, linkedin, email, empresaId, payload,
    avisoEmpresaDivergente, fallbackArea, senioridadeInferida, statusNaoReconhecido,
    servicosProdutoInvalidos: servicosProdutoInvalidos.length > 0 ? servicosProdutoInvalidos : undefined,
  };
}

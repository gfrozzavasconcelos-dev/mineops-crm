/**
 * Preparação (pura, nunca grava nada) de uma linha de contato vinda de CSV —
 * compartilhada pela importação geral (`/importar`) e pela importação de
 * contatos dentro da página de uma empresa (`empresas/$id.tsx`), para nunca
 * existir uma segunda régua de normalização divergente entre os dois fluxos.
 *
 * Quando `empresaFixa` é informada (fluxo da página da empresa), a coluna
 * "Empresa" do CSV NUNCA resolve nem substitui a empresa de destino — o
 * `empresa_id` da página sempre prevalece; uma divergência só gera aviso.
 *
 * Quando `resolverEmpresaPorNome` é informada (importação geral — ver
 * `resolverEmpresasDaImportacao`, dedupe.ts), uma empresa ausente do CRM
 * NUNCA invalida a linha: vira `empresaNovaPendente` (chave + nome de
 * exibição), resolvida para um `empresa_id` real só na confirmação, depois
 * que as empresas novas forem criadas em lote. Empresa AMBÍGUA ou com nome
 * inválido continua invalidando a linha (nunca escolhe sozinha).
 */
import { classificarAreaContatoDetalhado, classificarSenioridadeContato, normalizarCanaisConversa } from "./classify";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "./situacao";
import { normalizarServicosProduto, type ResolucaoEmpresaImportacao } from "./dedupe";

export type LinhaContatoPreparada = {
  linha: number;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresaId: string | null;
  /** Empresa nova ainda sem `empresa_id` — resolvida na confirmação (importação geral). */
  empresaNovaPendente?: { chave: string; nomeExibicao: string };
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
  ctx: {
    empresaIdByName?: Record<string, string>;
    empresaFixa?: { id: string; nome: string };
    resolverEmpresaPorNome?: (nomeCsv: string) => ResolucaoEmpresaImportacao | null;
  },
): LinhaContatoPreparada {
  const nome = (r["Nome"] ?? r["nome"] ?? "").trim();
  const empresaCsvNome = (r["Empresa"] ?? r["empresa"] ?? "").trim();
  const linkedin = r["LinkedIn"] ?? r["linkedin"] ?? null;
  const email = r["Email"] ?? r["email"] ?? null;

  let empresaId: string | null = null;
  let avisoEmpresaDivergente: string | undefined;
  let empresaNovaPendente: { chave: string; nomeExibicao: string } | undefined;

  if (ctx.empresaFixa) {
    empresaId = ctx.empresaFixa.id;
    if (empresaCsvNome && empresaCsvNome.toLowerCase().trim() !== ctx.empresaFixa.nome.toLowerCase().trim()) {
      avisoEmpresaDivergente = `Empresa "${empresaCsvNome}" no arquivo será substituída por "${ctx.empresaFixa.nome}" (empresa desta página)`;
    }
  } else if (ctx.resolverEmpresaPorNome) {
    if (!nome) {
      // Segue para a checagem de nome vazio abaixo, sem gastar resolução de empresa.
    } else if (!empresaCsvNome) {
      // Mesmo comportamento de antes desta tarefa: célula "Empresa" vazia
      // continua invalidando a linha (fora do escopo desta correção, que é
      // especificamente sobre uma empresa NOMEADA que ainda não existe).
      return { linha, nome, linkedin, email, empresaId: null, payload: null, motivoInvalido: 'Empresa "—" não encontrada' };
    } else {
      const resolucao = ctx.resolverEmpresaPorNome(empresaCsvNome);
      if (!resolucao) {
        return { linha, nome, linkedin, email, empresaId: null, payload: null, motivoInvalido: `Empresa "${empresaCsvNome}" não encontrada` };
      } else if (resolucao.status === "existing") {
        empresaId = resolucao.empresaId;
      } else if (resolucao.status === "new") {
        empresaNovaPendente = { chave: resolucao.chave as string, nomeExibicao: resolucao.nomeExibicao };
      } else if (resolucao.status === "ambiguous") {
        const nomesCandidatos = (resolucao.candidatos ?? []).map((c) => c.nome).join(", ");
        return {
          linha, nome, linkedin, email, empresaId: null, payload: null,
          motivoInvalido: `Empresa "${empresaCsvNome}" é ambígua (candidatas: ${nomesCandidatos}) — revisão manual necessária`,
        };
      } else {
        return { linha, nome, linkedin, email, empresaId: null, payload: null, motivoInvalido: `Nome de empresa inválido: "${empresaCsvNome}"` };
      }
    }
  } else {
    const chave = empresaCsvNome.toLowerCase().trim();
    empresaId = chave ? ctx.empresaIdByName?.[chave] ?? null : null;
  }

  if (!nome) return { linha, nome, linkedin, email, empresaId, payload: null, motivoInvalido: "Nome vazio" };
  if (!ctx.resolverEmpresaPorNome && !ctx.empresaFixa && !empresaId) {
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
    linha, nome, linkedin, email, empresaId, empresaNovaPendente, payload,
    avisoEmpresaDivergente, fallbackArea, senioridadeInferida, statusNaoReconhecido,
    servicosProdutoInvalidos: servicosProdutoInvalidos.length > 0 ? servicosProdutoInvalidos : undefined,
  };
}

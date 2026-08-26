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
import {
  classificarAreaContatoDetalhado,
  classificarSenioridadeContato,
  normalizarCanaisConversa,
} from "./classify";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "./situacao";
import {
  normalizarEmpresaChaveComparacao,
  normalizarEmpresaChaveEstrita,
} from "./identidadeEmpresa";
import type { ResolucaoEmpresaImportacao } from "./dedupe";
import type { ServicoProdutoContato } from "./constants";

/**
 * Regra comercial fixa desta importação (2026-08-20, a pedido explícito do
 * usuário): todo contato criado por este fluxo entra com Prioridade "Média"
 * e produto de interesse "SIMUL8", independente do que vier no CSV — o
 * classificador automático de prioridade (`classificarContato`) e a coluna
 * "Serviço/Produto" do arquivo NÃO se aplicam aqui.
 *
 * ESTENDIDA em 2026-08-25 (pedido explícito do usuário) para também fixar
 * Canal = "LinkedIn" (`CANAL_IMPORTACAO`, valor canônico de `CANAIS` em
 * constants.ts) e Responsável = "Guilherme" (`ctx.responsavelIdImportacao`,
 * resolvido pelo CHAMADOR via `resolverResponsavelPorPrimeiroNome` —
 * responsaveis.ts — nunca lido do CSV, nunca um UUID fixo aqui). Regra
 * OBRIGATÓRIA da importação, não um fallback visual: mesmo que o arquivo
 * traga "Canal=E-mail" ou nenhum responsável, o payload final sempre sai com
 * os três valores fixos abaixo. Vale só para contatos NOVOS — a análise de
 * dedupe (dedupe.ts) nunca deixa esta função ser chamada para um contato já
 * existente ser atualizado; ver `analisarContatosParaImportar`.
 */
const PRIORIDADE_IMPORTACAO = "Média";
const SERVICOS_PRODUTOS_IMPORTACAO: ServicoProdutoContato[] = ["SIMUL8"];
/** Valor canônico de `CANAIS` (constants.ts) — nunca uma variante textual própria. */
const CANAL_IMPORTACAO = "LinkedIn";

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
  fallbackSenioridade?: boolean;
  statusNaoReconhecido?: boolean;
};

export function prepararLinhaContatoCSV(
  r: Record<string, string>,
  linha: number,
  ctx: {
    empresaIdByName?: Record<string, string>;
    empresaFixa?: { id: string; nome: string };
    resolverEmpresaPorNome?: (nomeCsv: string) => ResolucaoEmpresaImportacao | null;
    /**
     * Regra obrigatória da importação (2026-08-25) — id do responsável
     * "Guilherme", resolvido pelo chamador (`resolverResponsavelPorPrimeiroNome`,
     * responsaveis.ts) contra a tabela `responsaveis` real. Obrigatório (não
     * opcional) de propósito: torna impossível compilar uma chamada que
     * esqueça de resolver o responsável antes de preparar o payload.
     */
    responsavelIdImportacao: string;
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
    // Comparação tolerante (fonte única identidadeEmpresa.ts — achado desta
    // auditoria): antes era `.toLowerCase().trim()` puro, então "Vale S.A."
    // no CSV avisava divergência mesmo importando na página da empresa
    // "Vale", apesar de serem a mesma empresa pela régua oficial do resto do
    // sistema (dedupe.ts, vinculoEmpresa.ts, duplicadosEmpresas.ts).
    if (
      empresaCsvNome &&
      normalizarEmpresaChaveComparacao(empresaCsvNome) !==
        normalizarEmpresaChaveComparacao(ctx.empresaFixa.nome)
    ) {
      avisoEmpresaDivergente = `Empresa "${empresaCsvNome}" no arquivo será substituída por "${ctx.empresaFixa.nome}" (empresa desta página)`;
    }
  } else if (ctx.resolverEmpresaPorNome) {
    if (!nome) {
      // Segue para a checagem de nome vazio abaixo, sem gastar resolução de empresa.
    } else if (!empresaCsvNome) {
      // Empresa não informada: o contato é importado sem vínculo (empresaId
      // permanece null) — nunca cria empresa a partir de nome vazio. Antes,
      // célula vazia invalidava a linha inteira; a partir desta tarefa só
      // produz um contato sem empresa, informado no resultado da importação.
    } else {
      const resolucao = ctx.resolverEmpresaPorNome(empresaCsvNome);
      if (!resolucao) {
        return {
          linha,
          nome,
          linkedin,
          email,
          empresaId: null,
          payload: null,
          motivoInvalido: `Empresa "${empresaCsvNome}" não encontrada`,
        };
      } else if (resolucao.status === "existing") {
        empresaId = resolucao.empresaId;
      } else if (resolucao.status === "new") {
        empresaNovaPendente = {
          chave: resolucao.chave as string,
          nomeExibicao: resolucao.nomeExibicao,
        };
      } else if (resolucao.status === "ambiguous") {
        const nomesCandidatos = (resolucao.candidatos ?? []).map((c) => c.nome).join(", ");
        return {
          linha,
          nome,
          linkedin,
          email,
          empresaId: null,
          payload: null,
          motivoInvalido: `Empresa "${empresaCsvNome}" é ambígua (candidatas: ${nomesCandidatos}) — revisão manual necessária`,
        };
      } else {
        return {
          linha,
          nome,
          linkedin,
          email,
          empresaId: null,
          payload: null,
          motivoInvalido: `Nome de empresa inválido: "${empresaCsvNome}"`,
        };
      }
    }
  } else {
    // Nenhuma chamada real usa este ramo hoje (nem empresaFixa nem
    // resolverEmpresaPorNome) — mantido por completude da assinatura. Chave
    // trocada para a fonte única (achado desta auditoria), consistente com
    // os outros dois ramos acima.
    const chave = normalizarEmpresaChaveEstrita(empresaCsvNome);
    empresaId = chave ? (ctx.empresaIdByName?.[chave] ?? null) : null;
  }

  if (!nome)
    return { linha, nome, linkedin, email, empresaId, payload: null, motivoInvalido: "Nome vazio" };
  if (!ctx.resolverEmpresaPorNome && !ctx.empresaFixa && !empresaId) {
    return {
      linha,
      nome,
      linkedin,
      email,
      empresaId,
      payload: null,
      motivoInvalido: `Empresa "${empresaCsvNome || "—"}" não encontrada`,
    };
  }

  const cargo = r["Cargo"] ?? r["cargo"] ?? "—";
  // "Área"/"Senioridade" no CSV (se vierem — arquivo antigo, ou coladas por
  // engano) NUNCA decidem o valor final: o CRM sempre calcula os dois só a
  // partir do Cargo (decisão do negócio, ver classificarAreaContatoDetalhado/
  // classificarSenioridadeContato em classify.ts) — nenhuma das duas colunas
  // faz mais parte do modelo de importação (2026-08-20, a pedido explícito do
  // usuário: "o CRM precisa identificar automaticamente a área e senioridade
  // com base na nomenclatura do cargo"). `areaOriginal` continua lido, só como
  // sinal SECUNDÁRIO de senioridade (classificarSenioridadeContato consulta o
  // cargo primeiro; área só entra se o cargo não render nada).
  const areaOriginal = r["Área"] ?? r["Area"] ?? r["area"] ?? null;
  const { area, fallback: fallbackArea } = classificarAreaContatoDetalhado({ cargo, areaOriginal });
  const senioridade = classificarSenioridadeContato({ cargo, areaOriginal });
  const fallbackSenioridade = senioridade === "Outro";
  const statusRaw = r["Status abordagem"] ?? r["Status"] ?? r["status"] ?? "";
  const status = normalizarStatusAbordagem(statusRaw);
  const statusNaoReconhecido = !!statusRaw.trim() && !isStatusAbordagemReconhecido(statusRaw);
  const canaisConversaRaw = r["Canais de conversa"] ?? r["Canais"] ?? r["canais_conversa"] ?? "";
  const canais_conversa = normalizarCanaisConversa(canaisConversaRaw);

  // Prioridade, Serviço/Produto, Canal, Responsável e Observações não são
  // decididos pelo CSV — mesmo vindo de um arquivo com essas colunas
  // preenchidas, o valor do arquivo nunca é usado aqui (ver
  // PRIORIDADE_IMPORTACAO/SERVICOS_PRODUTOS_IMPORTACAO/CANAL_IMPORTACAO
  // acima e ctx.responsavelIdImportacao).
  const payload: Record<string, unknown> = {
    nome,
    cargo,
    empresa_id: empresaId,
    area,
    senioridade,
    linkedin,
    email,
    telefone: r["Telefone"] ?? null,
    status,
    prioridade: PRIORIDADE_IMPORTACAO,
    canal_principal: CANAL_IMPORTACAO,
    fonte: r["Fonte"] ?? "LinkedIn",
    canais_conversa,
    observacoes: null,
    servicos_produtos: SERVICOS_PRODUTOS_IMPORTACAO,
    responsavel_id: ctx.responsavelIdImportacao,
  };

  return {
    linha,
    nome,
    linkedin,
    email,
    empresaId,
    empresaNovaPendente,
    payload,
    avisoEmpresaDivergente,
    fallbackArea,
    fallbackSenioridade,
    statusNaoReconhecido,
  };
}

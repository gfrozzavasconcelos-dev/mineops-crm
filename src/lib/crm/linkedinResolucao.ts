/**
 * Motor de resolução de identidade (Seções 8/9 do pedido) — pontuação de
 * confiança explícita e explicável para decidir se um candidato do CRM é o
 * mesmo perfil do LinkedIn sendo visto. Puro (nenhuma consulta ao Supabase
 * aqui) para ser 100% testável com fixtures — a orquestração de QUAIS
 * consultas rodar continua em `background.js` (Chrome extension); este
 * módulo só decide, dado um conjunto de candidatos já carregado, qual(is)
 * vence(m) e com que confiança.
 *
 * Pesos e faixas iniciais (ajustados a partir dos testes desta tarefa, não
 * copiados cegamente de nenhuma fonte externa — ver `linkedinResolucao.test.ts`).
 */
import { normalizarUrlLinkedin } from "./linkedinIdentity";
import { normalizeEmailChave } from "./dedupe";
import { nomesIguais, similaridadeNomes, tokensSignificativosNome } from "./identidadeNome";
import {
  normalizarEmpresaChaveEstrita,
  normalizarEmpresaChaveComparacao,
  resolverAliasEmpresaConfirmado,
} from "./identidadeEmpresa";

export type PerfilParaResolucao = {
  slugCanonico: string | null;
  chaveComparacao: string | null;
  nome: string | null;
  cargo?: string | null;
  empresaTexto?: string | null;
  /** empresa_id já confirmado pelo usuário no painel (mais forte que empresaTexto). */
  empresaIdConhecido?: string | null;
  email?: string | null;
};

export type CandidatoParaResolucao = {
  id: string;
  nome: string;
  cargo?: string | null;
  linkedin?: string | null;
  linkedinNormalizado?: string | null;
  empresaId?: string | null;
  empresaNome?: string | null;
  email?: string | null;
};

export type SinalPontuacao = { sinal: string; pontos: number };

export type NivelConfianca = "exato" | "seguro" | "possivel" | "nao_encontrado";

export type ResultadoPontuacao = {
  candidatoId: string;
  score: number;
  sinaisPositivos: SinalPontuacao[];
  sinaisNegativos: SinalPontuacao[];
  nivel: NivelConfianca;
};

/**
 * Faixas de confiança (Seção 9) — únicas, usadas tanto pela pontuação
 * individual quanto pela decisão final. `POSSIVEL_MIN = 40` captura com
 * folga o peso de "nome_exato" isolado (55 — Nível F do pedido: "nome forte
 * sem empresa, com LinkedIn ausente no CRM" — deve aparecer como possível
 * correspondência para revisão manual, nunca desaparecer como "não
 * encontrado"). Um nome apenas SIMILAR (não exato) isolado (30) fica abaixo
 * desse piso de propósito — não é sinal suficiente para sequer SUGERIR uma
 * identidade específica sem mais nenhum outro sinal.
 */
export const FAIXAS_CONFIANCA = {
  EXATO_MIN: 95,
  SEGURO_MIN: 80,
  POSSIVEL_MIN: 40,
} as const;

export function classificarNivelPorScore(score: number): NivelConfianca {
  if (score >= FAIXAS_CONFIANCA.EXATO_MIN) return "exato";
  if (score >= FAIXAS_CONFIANCA.SEGURO_MIN) return "seguro";
  if (score >= FAIXAS_CONFIANCA.POSSIVEL_MIN) return "possivel";
  return "nao_encontrado";
}

const LIMIAR_SIMILARIDADE_ALTA = 0.7;

/**
 * Pontua UM candidato contra o perfil — nunca decide sozinho entre múltiplos
 * candidatos (isso é `resolverContato`, abaixo). Cada sinal aplicado fica
 * registrado (nunca só o score final) para auditoria/depuração.
 */
export function pontuarCandidato(perfil: PerfilParaResolucao, candidato: CandidatoParaResolucao): ResultadoPontuacao {
  const positivos: SinalPontuacao[] = [];
  const negativos: SinalPontuacao[] = [];

  // --- LinkedIn ---------------------------------------------------------
  if (perfil.slugCanonico) {
    if (candidato.linkedinNormalizado && candidato.linkedinNormalizado === perfil.slugCanonico) {
      positivos.push({ sinal: "slug_canonico_igual", pontos: 100 });
    } else {
      const parseCandidato = candidato.linkedin ? normalizarUrlLinkedin(candidato.linkedin) : null;
      if (parseCandidato?.valido && parseCandidato.slugCanonico === perfil.slugCanonico) {
        positivos.push({ sinal: "url_normalizada_igual", pontos: 95 });
      } else if (parseCandidato?.valido && perfil.chaveComparacao && parseCandidato.chaveComparacao === perfil.chaveComparacao) {
        positivos.push({ sinal: "chave_agressiva_linkedin_igual", pontos: 95 });
      } else if (candidato.linkedinNormalizado || parseCandidato?.valido) {
        // Candidato já tem uma identidade de LinkedIn própria, válida e
        // DIFERENTE da do perfil — sinal forte de que não é a mesma pessoa.
        negativos.push({ sinal: "linkedin_conflitante", pontos: -100 });
      }
    }
  }

  // --- E-mail -------------------------------------------------------------
  if (perfil.email && candidato.email) {
    const a = normalizeEmailChave(perfil.email);
    const b = normalizeEmailChave(candidato.email);
    if (a && a === b) positivos.push({ sinal: "email_igual", pontos: 100 });
  }

  // --- Nome -----------------------------------------------------------
  // Peso ajustado para 55 (exemplo do pedido sugeria 40) — com 40, nome
  // exato + empresa normalizada exata (25) somava 65, sempre abaixo de
  // SEGURO_MIN (80): o Nível D/E do pedido ("nome forte + empresa forte" =
  // "confiança alta") nunca seria alcançado por esses dois sinais juntos.
  // Ajustado por teste real (linkedinResolucao.test.ts), não copiado
  // cegamente — ver nota da Seção 9 do pedido.
  if (nomesIguais(perfil.nome, candidato.nome)) {
    positivos.push({ sinal: "nome_exato", pontos: 55 });
  } else {
    const similaridade = similaridadeNomes(perfil.nome, candidato.nome);
    if (similaridade >= LIMIAR_SIMILARIDADE_ALTA) {
      positivos.push({ sinal: "nome_similaridade_alta", pontos: 30 });
    }
  }

  // --- Empresa --------------------------------------------------------
  if (perfil.empresaIdConhecido && candidato.empresaId) {
    if (perfil.empresaIdConhecido === candidato.empresaId) {
      positivos.push({ sinal: "empresa_id_confirmado", pontos: 30 });
    } else {
      negativos.push({ sinal: "empresa_divergente", pontos: -40 });
    }
  } else if (perfil.empresaTexto && candidato.empresaNome) {
    const aliasId = resolverAliasEmpresaConfirmado(perfil.empresaTexto);
    const chaveEstritaA = normalizarEmpresaChaveEstrita(perfil.empresaTexto);
    const chaveEstritaB = normalizarEmpresaChaveEstrita(candidato.empresaNome);
    const chaveSoltaA = normalizarEmpresaChaveComparacao(perfil.empresaTexto);
    const chaveSoltaB = normalizarEmpresaChaveComparacao(candidato.empresaNome);
    if (aliasId && candidato.empresaId && aliasId === candidato.empresaId) {
      positivos.push({ sinal: "empresa_alias_confirmado", pontos: 30 });
    } else if (chaveEstritaA && chaveEstritaA === chaveEstritaB) {
      positivos.push({ sinal: "empresa_normalizada_exata", pontos: 25 });
    } else if (chaveSoltaA && chaveSoltaA === chaveSoltaB) {
      positivos.push({ sinal: "empresa_normalizada_exata", pontos: 25 });
    } else {
      negativos.push({ sinal: "empresa_divergente", pontos: -40 });
    }
  }

  // --- Cargo (sinal fraco, nunca decide sozinho) -----------------------
  if (perfil.cargo && candidato.cargo) {
    const tokensPerfil = new Set(tokensSignificativosNome(perfil.cargo));
    const tokensCandidato = new Set(tokensSignificativosNome(candidato.cargo));
    let comuns = 0;
    for (const t of tokensPerfil) if (tokensCandidato.has(t)) comuns++;
    if (comuns > 0) positivos.push({ sinal: "cargo_tokens_relevantes", pontos: 10 });
  }

  const score = [...positivos, ...negativos].reduce((acc, s) => acc + s.pontos, 0);
  return {
    candidatoId: candidato.id,
    score,
    sinaisPositivos: positivos,
    sinaisNegativos: negativos,
    nivel: classificarNivelPorScore(score),
  };
}

export type StatusResolucao =
  | "exact_linkedin"
  | "linkedin_and_name"
  | "exact_name_and_company"
  | "possible_match"
  | "ambiguous"
  | "not_found";

export type DecisaoResolucao = {
  status: StatusResolucao;
  contatoId: string | null;
  /** Todos os candidatos pontuados, ordenados do maior para o menor score — nunca só o vencedor (auditoria). */
  pontuacoes: ResultadoPontuacao[];
  conflitos: string[];
};

/**
 * Decide o resultado final a partir de todos os candidatos já pontuados —
 * nunca escolhe "o primeiro" em caso de empate/ambiguidade (Seção 19): só
 * retorna um contato quando exatamente 1 candidato está no nível mais alto
 * atingido por algum candidato. Dois ou mais no mesmo nível => "ambiguous".
 */
export function resolverContato(
  perfil: PerfilParaResolucao,
  candidatos: readonly CandidatoParaResolucao[],
): DecisaoResolucao {
  const pontuacoes = candidatos
    .map((c) => pontuarCandidato(perfil, c))
    .sort((a, b) => b.score - a.score);

  const porNivel = (nivel: NivelConfianca) => pontuacoes.filter((p) => p.nivel === nivel);
  const exatos = porNivel("exato");
  const seguros = porNivel("seguro");
  const possiveis = porNivel("possivel");

  if (exatos.length === 1) {
    return { status: "exact_linkedin", contatoId: exatos[0].candidatoId, pontuacoes, conflitos: [] };
  }
  if (exatos.length > 1) {
    return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_EXATOS"] };
  }
  if (seguros.length === 1) {
    const vencedor = seguros[0];
    const viaLinkedin = vencedor.sinaisPositivos.some((s) => s.sinal.includes("linkedin") || s.sinal.includes("url_normalizada"));
    const status: StatusResolucao = viaLinkedin ? "linkedin_and_name" : "exact_name_and_company";
    return { status, contatoId: vencedor.candidatoId, pontuacoes, conflitos: [] };
  }
  if (seguros.length > 1) {
    return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_SEGUROS"] };
  }
  if (possiveis.length === 1) {
    return { status: "possible_match", contatoId: possiveis[0].candidatoId, pontuacoes, conflitos: [] };
  }
  if (possiveis.length > 1) {
    return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_POSSIVEIS"] };
  }
  return { status: "not_found", contatoId: null, pontuacoes, conflitos: [] };
}

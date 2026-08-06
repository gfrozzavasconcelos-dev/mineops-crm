// ---------------------------------------------------------------------------
// RESOLVEDOR ROBUSTO DE CONTATO — encontra o contato já cadastrado que
// corresponde a um perfil observado (extensão, importação, colagem manual),
// SEM depender de a URL do LinkedIn ser idêntica.
//
// Problema real: a extensão casava só por `linkedin_normalizado` exato. Perfil
// aberto por URL antiga, com `?trk=`, por subdomínio `br.linkedin.com`, ou
// servido com URN interno (`/in/ACwAAA...`) não casava — e o operador criava um
// contato duplicado sem perceber.
//
// Este módulo é DOMÍNIO PURO: nenhuma consulta, nenhum `chrome.*`, nenhum
// `supabase`. Recebe os candidatos já carregados e devolve a decisão com
// evidência. A extensão consome; nunca reimplementa.
//
// Reaproveita as réguas existentes, nunca cria outra:
//   - linkedinIdentity.ts  — normalização de URL, slug canônico, âncora ASCII
//   - identidadeNome.ts    — tokens, assinatura reduzida, similaridade
//   - identidadeEmpresa.ts — chave de comparação de empresa
//   - dedupe.ts            — normalização de e-mail
// ---------------------------------------------------------------------------

import { normalizarUrlLinkedin, calcularChaveComparacaoSlug } from "./linkedinIdentity";
import {
  normalizarNomeEstrito,
  assinaturaReduzida,
  similaridadeNomes,
  nomesMuitoDiferentes,
} from "./identidadeNome";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa";
import { normalizeEmailChave } from "./dedupe";

/** O que foi observado no perfil — todo campo é opcional. */
export type PerfilObservado = {
  linkedin?: string | null;
  nome?: string | null;
  email?: string | null;
  telefone?: string | null;
  cargo?: string | null;
  empresaNome?: string | null;
};

/** Contato já cadastrado, na forma mínima que o resolvedor precisa. */
export type ContatoCandidato = {
  id: string;
  nome: string;
  linkedin?: string | null;
  linkedin_normalizado?: string | null;
  email?: string | null;
  telefone?: string | null;
  cargo?: string | null;
  empresa_id?: string | null;
  empresaNome?: string | null;
};

export type ConfiancaContato =
  "confirmado" | "provavel" | "possivel" | "ambiguo" | "nao_encontrado";

export type CandidatoContato = {
  contatoId: string;
  nome: string;
  /** 0..1 — ordena; a decisão é a `confianca`. */
  score: number;
  evidencias: string[];
  /** Sinais que CONTRADIZEM o casamento (nome muito diferente, outra empresa). */
  conflitos: string[];
};

export type ResultadoResolucaoContato = {
  confianca: ConfiancaContato;
  /** Preenchido SÓ quando `confianca === "confirmado"` e não há conflito. */
  contatoId: string | null;
  candidatos: CandidatoContato[];
  /** true quando associar automaticamente seria inseguro. */
  exigeConfirmacao: boolean;
};

/** Só dígitos; ignora DDI/zeros à esquerda comparando os 8 últimos. */
export function normalizarTelefoneChave(raw: string | null | undefined): string | null {
  const digitos = String(raw ?? "").replace(/\D/g, "");
  if (digitos.length < 8) return null;
  return digitos.slice(-8);
}

/**
 * Evidências, nomeadas. O desempate por nome exato precisa reconhecer duas
 * delas; comparar por literal solto quebraria em silêncio se o texto mudasse.
 */
export const EVID_SLUG_EXATO = "mesmo perfil do LinkedIn (slug idêntico após normalizar)";
export const EVID_SLUG_EQUIVALENTE = "slug do LinkedIn equivalente (varia só acento/pontuação)";
export const EVID_EMAIL = "mesmo e-mail";
export const EVID_TELEFONE = "mesmo telefone";
export const EVID_NOME_EMPRESA = "mesmo nome na mesma empresa";
export const EVID_NOME = "mesmo nome";
export const EVID_ASSINATURA = "mesmo primeiro e último nome";
export const EVID_CARGO = "mesmo cargo";

const PESO = {
  slugExato: 1,
  slugChaveComparacao: 0.95,
  email: 0.95,
  telefone: 0.8,
  nomeMaisEmpresa: 0.8,
  nomeAssinatura: 0.55,
  similaridadeNome: 0.5,
  cargoIgual: 0.1,
};

/**
 * Resolve um perfil observado contra os contatos cadastrados.
 *
 * Vinculação automática exige DUAS coisas: confiança alta (slug ou e-mail) E
 * ausência de conflito. Um slug igual com nome completamente diferente é sinal
 * de perfil trocado/reciclado — associar nesse caso sobrescreveria a pessoa
 * errada, o que é pior do que pedir confirmação.
 */
export function resolverContato(
  perfil: PerfilObservado,
  candidatos: ContatoCandidato[],
): ResultadoResolucaoContato {
  const vazio: ResultadoResolucaoContato = {
    confianca: "nao_encontrado",
    contatoId: null,
    candidatos: [],
    exigeConfirmacao: false,
  };
  if (!candidatos.length) return vazio;

  const obsLinkedin = normalizarUrlLinkedin(perfil.linkedin);
  const obsSlug = obsLinkedin.valido ? obsLinkedin.slugCanonico : null;
  const obsSlugChave = obsSlug ? calcularChaveComparacaoSlug(obsSlug) : null;
  const obsEmail = normalizeEmailChave(perfil.email);
  const obsTelefone = normalizarTelefoneChave(perfil.telefone);
  const obsNome = normalizarNomeEstrito(perfil.nome);
  const obsAssinatura = assinaturaReduzida(perfil.nome);
  const obsEmpresa = normalizarEmpresaChaveComparacao(perfil.empresaNome);
  const obsCargo = normalizarEmpresaChaveComparacao(perfil.cargo);

  const avaliados: CandidatoContato[] = [];

  for (const c of candidatos) {
    const evidencias: string[] = [];
    const conflitos: string[] = [];
    let score = 0;

    // --- LinkedIn ----------------------------------------------------------
    const candLinkedin = normalizarUrlLinkedin(c.linkedin_normalizado ?? c.linkedin);
    const candSlug = candLinkedin.valido ? candLinkedin.slugCanonico : null;
    if (obsSlug && candSlug) {
      if (obsSlug === candSlug) {
        evidencias.push(EVID_SLUG_EXATO);
        score = Math.max(score, PESO.slugExato);
      } else {
        const candChave = calcularChaveComparacaoSlug(candSlug);
        if (obsSlugChave && candChave && obsSlugChave === candChave) {
          // Mesma pessoa com grafia diferente do slug (acento percent-encoded,
          // hífen a mais). Forte, mas não idêntico.
          evidencias.push(EVID_SLUG_EQUIVALENTE);
          score = Math.max(score, PESO.slugChaveComparacao);
        }
      }
    }

    // --- E-mail ------------------------------------------------------------
    const candEmail = normalizeEmailChave(c.email);
    if (obsEmail && candEmail && obsEmail === candEmail) {
      evidencias.push(EVID_EMAIL);
      score = Math.max(score, PESO.email);
    }

    // --- Telefone ----------------------------------------------------------
    const candTelefone = normalizarTelefoneChave(c.telefone);
    if (obsTelefone && candTelefone && obsTelefone === candTelefone) {
      evidencias.push(EVID_TELEFONE);
      score = Math.max(score, PESO.telefone);
    }

    // --- Nome (+ empresa) --------------------------------------------------
    const candNome = normalizarNomeEstrito(c.nome);
    const mesmoNome = Boolean(obsNome && candNome && obsNome === candNome);
    const candEmpresa = normalizarEmpresaChaveComparacao(c.empresaNome);
    if (mesmoNome && obsEmpresa && candEmpresa && obsEmpresa === candEmpresa) {
      evidencias.push(EVID_NOME_EMPRESA);
      score = Math.max(score, PESO.nomeMaisEmpresa);
    } else if (mesmoNome) {
      evidencias.push(EVID_NOME);
      score = Math.max(score, PESO.similaridadeNome);
    } else {
      const candAssinatura = assinaturaReduzida(c.nome);
      if (obsAssinatura && candAssinatura && obsAssinatura === candAssinatura) {
        evidencias.push(EVID_ASSINATURA);
        score = Math.max(score, PESO.nomeAssinatura);
      } else {
        const sim = similaridadeNomes(perfil.nome, c.nome);
        if (sim >= 0.7) {
          evidencias.push(`nome ${Math.round(sim * 100)}% similar`);
          score = Math.max(score, PESO.similaridadeNome * sim);
        }
      }
    }

    // Cargo igual não identifica ninguém sozinho — só reforça.
    const candCargo = normalizarEmpresaChaveComparacao(c.cargo);
    if (evidencias.length && obsCargo && candCargo && obsCargo === candCargo) {
      evidencias.push(EVID_CARGO);
      score = Math.min(1, score + PESO.cargoIgual);
    }

    // --- CONFLITOS ---------------------------------------------------------
    // Só contam quando já existe alguma evidência: sem evidência, o candidato
    // simplesmente não entra na lista.
    if (evidencias.length) {
      if (perfil.nome && c.nome && nomesMuitoDiferentes(perfil.nome, c.nome)) {
        conflitos.push(CONFLITO_NOME_DIFERENTE);
      }
      if (obsEmail && candEmail && obsEmail !== candEmail) {
        conflitos.push(CONFLITO_EMAIL_DIFERENTE);
      }
      if (obsEmpresa && candEmpresa && obsEmpresa !== candEmpresa) {
        conflitos.push(CONFLITO_EMPRESA_DIFERENTE);
      }
      if (obsSlug && candSlug && obsSlug !== candSlug) {
        conflitos.push(CONFLITO_LINKEDIN_DIFERENTE);
      }
      avaliados.push({ contatoId: c.id, nome: c.nome, score, evidencias, conflitos });
    }
  }

  if (!avaliados.length) return vazio;

  avaliados.sort((a, b) => b.score - a.score);
  let topo = avaliados[0];

  // Empate técnico: escolher pelo score seria adivinhar, porque o score empatou.
  const empatados = avaliados.filter((a) => Math.abs(a.score - topo.score) < 0.05);
  if (empatados.length > 1) {
    // Uma exceção, e só uma: quando o empate vem de um sinal que os dois
    // compartilham (tipicamente o MESMO slug do LinkedIn, que não tem índice
    // único no banco e de fato colide entre pessoas diferentes) e apenas UM
    // deles tem o nome exatamente igual ao do perfil, é esse. É o que um humano
    // faria olhando a mesma tela — e é a regra que a extensão já aplicava.
    // Nome parecido não conta: tem de ser igual.
    const comNomeExato = empatados.filter(
      (c) => c.evidencias.includes(EVID_NOME) || c.evidencias.includes(EVID_NOME_EMPRESA),
    );
    if (comNomeExato.length !== 1) {
      return {
        confianca: "ambiguo",
        contatoId: null,
        candidatos: avaliados,
        exigeConfirmacao: true,
      };
    }
    topo = comNomeExato[0];
  }

  // CONFLITO BLOQUEIA o automático, por mais alto que seja o score. Slug igual
  // com nome totalmente diferente costuma ser perfil reciclado ou colagem
  // errada — sobrescrever a pessoa errada é pior do que pedir confirmação.
  if (topo.conflitos.length > 0) {
    return {
      confianca: topo.score >= PESO.slugChaveComparacao ? "provavel" : "possivel",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
  }

  if (topo.score >= PESO.slugChaveComparacao) {
    return {
      confianca: "confirmado",
      contatoId: topo.contatoId,
      candidatos: avaliados,
      exigeConfirmacao: false,
    };
  }
  if (topo.score >= 0.7) {
    return {
      confianca: "provavel",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
  }
  return { confianca: "possivel", contatoId: null, candidatos: avaliados, exigeConfirmacao: true };
}

/**
 * Conflitos, como constantes — a extensão precisa reconhecer o conflito de NOME
 * especificamente, e comparar por string literal dos dois lados sairia de
 * sincronia sem ninguém notar.
 */
export const CONFLITO_NOME_DIFERENTE = "nome completamente diferente";
export const CONFLITO_EMAIL_DIFERENTE = "e-mail diferente";
export const CONFLITO_EMPRESA_DIFERENTE = "empresa diferente da cadastrada";
export const CONFLITO_LINKEDIN_DIFERENTE = "URL de LinkedIn diferente";

/**
 * O vínculo pode ser aceito sem perguntar ao operador?
 *
 * `confirmado` sim, por definição. O caso interessante é o outro: perfil com o
 * MESMO LinkedIn, mas empresa (ou e-mail) diferente da cadastrada. Isso é troca
 * de emprego, o evento comercial mais comum da base — não outra pessoa. Barrar
 * aí obrigaria o operador a reconfirmar manualmente todo contato que mudou de
 * empresa, e o custo de errar é baixo: o LinkedIn é o mesmo perfil.
 *
 * Nome completamente diferente continua barrando sempre, em qualquer confiança:
 * slug reciclado ou colado errado sobrescreveria a pessoa errada, e esse erro
 * não é reversível sozinho.
 *
 * Esta política existe aqui, e não dentro da extensão, porque as duas pontas
 * gravam no mesmo Supabase — duas respostas para "posso vincular?" é como a
 * base fica suja.
 */
export function vinculoAutomaticoPermitido(res: ResultadoResolucaoContato): boolean {
  if (res.confianca === "confirmado") return true;
  if (res.confianca !== "provavel") return false;
  if (res.candidatos.length !== 1) return false;
  const unico = res.candidatos[0];
  if (unico.conflitos.includes(CONFLITO_NOME_DIFERENTE)) return false;
  // Só o LinkedIn sustenta um vínculo automático apesar de conflito. Nome ou
  // telefone com empresa divergente continua exigindo confirmação.
  return unico.evidencias.some((e) => e.includes("LinkedIn"));
}

export const LABEL_CONFIANCA_CONTATO: Record<ConfiancaContato, string> = {
  confirmado: "Contato identificado",
  provavel: "Provável — confirmar antes de vincular",
  possivel: "Possível — revisar",
  ambiguo: "Ambíguo — mais de um contato corresponde",
  nao_encontrado: "Nenhum contato correspondente",
};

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
        evidencias.push("mesmo perfil do LinkedIn (slug idêntico após normalizar)");
        score = Math.max(score, PESO.slugExato);
      } else {
        const candChave = calcularChaveComparacaoSlug(candSlug);
        if (obsSlugChave && candChave && obsSlugChave === candChave) {
          // Mesma pessoa com grafia diferente do slug (acento percent-encoded,
          // hífen a mais). Forte, mas não idêntico.
          evidencias.push("slug do LinkedIn equivalente (varia só acento/pontuação)");
          score = Math.max(score, PESO.slugChaveComparacao);
        }
      }
    }

    // --- E-mail ------------------------------------------------------------
    const candEmail = normalizeEmailChave(c.email);
    if (obsEmail && candEmail && obsEmail === candEmail) {
      evidencias.push("mesmo e-mail");
      score = Math.max(score, PESO.email);
    }

    // --- Telefone ----------------------------------------------------------
    const candTelefone = normalizarTelefoneChave(c.telefone);
    if (obsTelefone && candTelefone && obsTelefone === candTelefone) {
      evidencias.push("mesmo telefone");
      score = Math.max(score, PESO.telefone);
    }

    // --- Nome (+ empresa) --------------------------------------------------
    const candNome = normalizarNomeEstrito(c.nome);
    const mesmoNome = Boolean(obsNome && candNome && obsNome === candNome);
    const candEmpresa = normalizarEmpresaChaveComparacao(c.empresaNome);
    if (mesmoNome && obsEmpresa && candEmpresa && obsEmpresa === candEmpresa) {
      evidencias.push("mesmo nome na mesma empresa");
      score = Math.max(score, PESO.nomeMaisEmpresa);
    } else if (mesmoNome) {
      evidencias.push("mesmo nome");
      score = Math.max(score, PESO.similaridadeNome);
    } else {
      const candAssinatura = assinaturaReduzida(c.nome);
      if (obsAssinatura && candAssinatura && obsAssinatura === candAssinatura) {
        evidencias.push("mesmo primeiro e último nome");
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
      evidencias.push("mesmo cargo");
      score = Math.min(1, score + PESO.cargoIgual);
    }

    // --- CONFLITOS ---------------------------------------------------------
    // Só contam quando já existe alguma evidência: sem evidência, o candidato
    // simplesmente não entra na lista.
    if (evidencias.length) {
      if (perfil.nome && c.nome && nomesMuitoDiferentes(perfil.nome, c.nome)) {
        conflitos.push("nome completamente diferente");
      }
      if (obsEmail && candEmail && obsEmail !== candEmail) {
        conflitos.push("e-mail diferente");
      }
      if (obsEmpresa && candEmpresa && obsEmpresa !== candEmpresa) {
        conflitos.push("empresa diferente da cadastrada");
      }
      if (obsSlug && candSlug && obsSlug !== candSlug) {
        conflitos.push("URL de LinkedIn diferente");
      }
      avaliados.push({ contatoId: c.id, nome: c.nome, score, evidencias, conflitos });
    }
  }

  if (!avaliados.length) return vazio;

  avaliados.sort((a, b) => b.score - a.score);
  const topo = avaliados[0];

  // Empate técnico: escolher um seria adivinhar.
  const empatados = avaliados.filter((a) => Math.abs(a.score - topo.score) < 0.05);
  if (empatados.length > 1) {
    return {
      confianca: "ambiguo",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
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

export const LABEL_CONFIANCA_CONTATO: Record<ConfiancaContato, string> = {
  confirmado: "Contato identificado",
  provavel: "Provável — confirmar antes de vincular",
  possivel: "Possível — revisar",
  ambiguo: "Ambíguo — mais de um contato corresponde",
  nao_encontrado: "Nenhum contato correspondente",
};

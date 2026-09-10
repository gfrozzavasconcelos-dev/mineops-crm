// ---------------------------------------------------------------------------
// DETECÇÃO DE CONTATOS DUPLICADOS — agrupa registros JÁ CADASTRADOS que parecem
// ser a mesma pessoa.
//
// Diferente de dedupe.ts, que analisa LINHAS DE UM CSV contra a base na hora da
// importação. Aqui o alvo é a base contra ela mesma: duplicata que já entrou.
//
// Domínio PURO. Não consulta, não exclui, não mescla, não arquiva. Só descreve
// o que encontrou e por quê — a decisão é humana, e a mesclagem depende da
// proposta E (RPC transacional), não aplicada.
//
// Reaproveita as réguas existentes:
//   - resolverContato.ts     — normalizarTelefoneChave
//   - linkedinIdentity.ts    — slug canônico
//   - identidadeNome.ts      — assinatura, similaridade
//   - identidadeEmpresa.ts   — chave de comparação de empresa
//   - dedupe.ts              — normalização de e-mail
// ---------------------------------------------------------------------------

import { normalizarUrlLinkedin } from "./linkedinIdentity";
import { normalizarNomeEstrito, assinaturaReduzida, similaridadeNomes } from "./identidadeNome";
import { normalizarEmpresaChaveComparacao } from "./identidadeEmpresa";
import { normalizeEmailChave } from "./dedupe";
import { normalizarTelefoneChave } from "./resolverContato";

export type ContatoDuplicavel = {
  id: string;
  nome: string;
  cargo?: string | null;
  linkedin?: string | null;
  linkedin_normalizado?: string | null;
  email?: string | null;
  telefone?: string | null;
  empresa_id?: string | null;
  empresaNome?: string | null;
  area?: string | null;
  senioridade?: string | null;
  status?: string | null;
  responsavel_id?: string | null;
  created_at?: string | null;
};

export type ClassificacaoDuplicado =
  "confirmado" | "provavel" | "possivel" | "homonimo" | "nao_duplicado";

export type GrupoDuplicado = {
  /** Estável: menor id do grupo. Serve de chave de lista e de decisão local. */
  chave: string;
  classificacao: ClassificacaoDuplicado;
  /** 0..1 — ordena a fila de revisão. */
  confianca: number;
  evidencias: string[];
  contatos: ContatoDuplicavel[];
  /**
   * Sinais que CONTRARIAM a fusão. Presença de conflito nunca deixa o grupo
   * chegar a "confirmado" — homônimo em empresas diferentes é o caso clássico.
   */
  conflitos: string[];
};

const PESO = {
  linkedin: 1,
  email: 0.95,
  telefone: 0.8,
  nomeEmpresa: 0.75,
  assinaturaEmpresa: 0.6,
  similaridadeEmpresa: 0.55,
};

/** Rótulo legível de cada classificação — usado pela tela de revisão. */
export const LABEL_CLASSIFICACAO_DUPLICADO: Record<ClassificacaoDuplicado, string> = {
  confirmado: "Duplicado confirmado",
  provavel: "Provável duplicado",
  possivel: "Possível duplicado",
  homonimo: "Homônimo (empresas diferentes)",
  nao_duplicado: "Não duplicado",
};

function slugDe(c: ContatoDuplicavel): string | null {
  const r = normalizarUrlLinkedin(c.linkedin_normalizado ?? c.linkedin);
  return r.valido ? r.slugCanonico : null;
}

/** União-busca simples — junta contatos ligados por qualquer sinal forte. */
class Uniao {
  private pai = new Map<string, string>();
  raiz(id: string): string {
    const p = this.pai.get(id);
    if (!p || p === id) {
      this.pai.set(id, id);
      return id;
    }
    const r = this.raiz(p);
    this.pai.set(id, r);
    return r;
  }
  juntar(a: string, b: string) {
    const ra = this.raiz(a);
    const rb = this.raiz(b);
    if (ra !== rb) this.pai.set(ra, rb);
  }
}

/**
 * Agrupa contatos suspeitos de serem a mesma pessoa.
 *
 * Estratégia: indexa por sinal forte (LinkedIn, e-mail, telefone, nome+empresa)
 * e une quem compartilha algum. Depois avalia cada grupo formado, produzindo
 * classificação, confiança, evidências e conflitos.
 *
 * `nome` sozinho NUNCA agrupa: homônimo é comum e agrupar por nome geraria uma
 * fila de revisão inútil. Nome só entra combinado com empresa ou similaridade
 * dentro da mesma empresa.
 */
export function detectarDuplicados(contatos: ContatoDuplicavel[]): GrupoDuplicado[] {
  const uniao = new Uniao();
  const porSlug = new Map<string, string[]>();
  const porEmail = new Map<string, string[]>();
  const porTelefone = new Map<string, string[]>();
  const porNomeEmpresa = new Map<string, string[]>();
  const porEmpresa = new Map<string, ContatoDuplicavel[]>();

  const indexar = (mapa: Map<string, string[]>, chave: string | null, id: string) => {
    if (!chave) return;
    const lista = mapa.get(chave) ?? [];
    lista.push(id);
    mapa.set(chave, lista);
  };

  for (const c of contatos) {
    indexar(porSlug, slugDe(c), c.id);
    indexar(porEmail, normalizeEmailChave(c.email), c.id);
    indexar(porTelefone, normalizarTelefoneChave(c.telefone), c.id);
    const nome = normalizarNomeEstrito(c.nome);
    const emp = normalizarEmpresaChaveComparacao(c.empresaNome) ?? c.empresa_id ?? null;
    if (nome && emp) indexar(porNomeEmpresa, `${nome}|${emp}`, c.id);
    if (emp) {
      const lista = porEmpresa.get(emp) ?? [];
      lista.push(c);
      porEmpresa.set(emp, lista);
    }
  }

  for (const mapa of [porSlug, porEmail, porTelefone, porNomeEmpresa]) {
    for (const ids of mapa.values()) {
      for (let i = 1; i < ids.length; i++) uniao.juntar(ids[0], ids[i]);
    }
  }

  // Nomes MUITO parecidos dentro da MESMA empresa ("Joao Silva" vs "João
  // Silva Jr"). Restrito à empresa de propósito: sem esse limite, a
  // comparação seria O(n²) sobre 3.165 contatos e encheria a fila de ruído.
  for (const lista of porEmpresa.values()) {
    if (lista.length < 2 || lista.length > 200) continue;
    for (let i = 0; i < lista.length; i++) {
      for (let j = i + 1; j < lista.length; j++) {
        if (similaridadeNomes(lista[i].nome, lista[j].nome) >= 0.85) {
          uniao.juntar(lista[i].id, lista[j].id);
        }
      }
    }
  }

  const porRaiz = new Map<string, ContatoDuplicavel[]>();
  for (const c of contatos) {
    const r = uniao.raiz(c.id);
    const lista = porRaiz.get(r) ?? [];
    lista.push(c);
    porRaiz.set(r, lista);
  }

  const grupos: GrupoDuplicado[] = [];
  for (const lista of porRaiz.values()) {
    if (lista.length < 2) continue;
    grupos.push(avaliarGrupo(lista));
  }
  // Mais confiáveis primeiro: são os que o usuário resolve mais rápido.
  grupos.sort((a, b) => b.confianca - a.confianca || b.contatos.length - a.contatos.length);
  return grupos;
}

function avaliarGrupo(lista: ContatoDuplicavel[]): GrupoDuplicado {
  const evidencias: string[] = [];
  const conflitos: string[] = [];
  let confianca = 0;

  const slugs = new Set(lista.map(slugDe).filter(Boolean) as string[]);
  const emails = new Set(
    lista.map((c) => normalizeEmailChave(c.email)).filter(Boolean) as string[],
  );
  const telefones = new Set(
    lista.map((c) => normalizarTelefoneChave(c.telefone)).filter(Boolean) as string[],
  );
  const empresas = new Set(
    lista
      .map((c) => normalizarEmpresaChaveComparacao(c.empresaNome) ?? c.empresa_id ?? null)
      .filter(Boolean) as string[],
  );
  const nomes = new Set(
    lista.map((c) => normalizarNomeEstrito(c.nome)).filter(Boolean) as string[],
  );
  const assinaturas = new Set(
    lista.map((c) => assinaturaReduzida(c.nome)).filter(Boolean) as string[],
  );

  if (slugs.size === 1 && lista.filter((c) => slugDe(c)).length > 1) {
    evidencias.push("mesmo perfil do LinkedIn");
    confianca = Math.max(confianca, PESO.linkedin);
  }
  if (emails.size === 1 && lista.filter((c) => normalizeEmailChave(c.email)).length > 1) {
    evidencias.push("mesmo e-mail");
    confianca = Math.max(confianca, PESO.email);
  }
  if (telefones.size === 1 && lista.filter((c) => normalizarTelefoneChave(c.telefone)).length > 1) {
    evidencias.push("mesmo telefone");
    confianca = Math.max(confianca, PESO.telefone);
  }
  if (nomes.size === 1 && empresas.size === 1) {
    evidencias.push("mesmo nome na mesma empresa");
    confianca = Math.max(confianca, PESO.nomeEmpresa);
  } else if (assinaturas.size === 1 && empresas.size === 1) {
    evidencias.push("mesmo primeiro e último nome, na mesma empresa");
    confianca = Math.max(confianca, PESO.assinaturaEmpresa);
  } else if (empresas.size === 1 && nomes.size > 1) {
    evidencias.push("nomes muito parecidos na mesma empresa");
    confianca = Math.max(confianca, PESO.similaridadeEmpresa);
  }

  // --- Conflitos ---------------------------------------------------------
  if (slugs.size > 1) conflitos.push("perfis de LinkedIn diferentes");
  if (emails.size > 1) conflitos.push("e-mails diferentes");
  if (empresas.size > 1) conflitos.push("empresas diferentes");

  let classificacao: ClassificacaoDuplicado;
  const soNomeSustenta =
    evidencias.length > 0 && !evidencias.some((e) => /LinkedIn|e-mail|telefone/i.test(e));

  if (empresas.size > 1 && soNomeSustenta) {
    // Mesma pessoa em duas empresas é possível, mas "mesmo nome, empresas
    // diferentes" é muito mais frequentemente homônimo. Nunca confirmar.
    classificacao = "homonimo";
  } else if (confianca >= PESO.email && conflitos.length === 0) {
    classificacao = "confirmado";
  } else if (confianca >= PESO.telefone) {
    classificacao = "provavel";
  } else if (confianca > 0) {
    classificacao = "possivel";
  } else {
    classificacao = "nao_duplicado";
  }

  const chave = lista.map((c) => c.id).sort()[0];
  return { chave, classificacao, confianca, evidencias, conflitos, contatos: lista };
}

/**
 * Sugestão de registro PRINCIPAL — apenas simulação para a tela; nada é gravado.
 *
 * Critério, em ordem: mais vínculos comerciais, depois com responsável, depois
 * mais campos preenchidos, depois o mais antigo. Nunca decide sozinho: a tela
 * mostra a sugestão e o usuário escolhe.
 */
export function sugerirPrincipal(
  grupo: GrupoDuplicado,
  vinculos: Record<
    string,
    { interacoes: number; tarefas: number; oportunidades: number; negocios: number }
  > = {},
): ContatoDuplicavel {
  const pontos = (c: ContatoDuplicavel) => {
    const v = vinculos[c.id];
    const totalVinculos = v ? v.interacoes + v.tarefas + v.oportunidades + v.negocios : 0;
    const camposPreenchidos = [
      c.email,
      c.telefone,
      c.linkedin,
      c.cargo,
      c.area,
      c.senioridade,
    ].filter((x) => x && String(x).trim()).length;
    return totalVinculos * 100 + (c.responsavel_id ? 50 : 0) + camposPreenchidos;
  };
  return [...grupo.contatos].sort((a, b) => {
    const d = pontos(b) - pontos(a);
    if (d !== 0) return d;
    // Empate: o mais antigo, que costuma ser o que outros registros referenciam.
    return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
  })[0];
}

export type ImpactoMesclagem = {
  principalId: string;
  duplicadosIds: string[];
  interacoesMovidas: number;
  tarefasMovidas: number;
  oportunidadesMovidas: number;
  negociosMovidos: number;
  /** Campos onde os registros discordam — exigem decisão explícita no merge. */
  camposEmConflito: { campo: string; valores: string[] }[];
};

/**
 * Descreve o que uma futura mesclagem faria. NÃO executa nada — a mesclagem
 * real depende da proposta E (RPC transacional), não aplicada.
 */
export function simularMesclagem(
  grupo: GrupoDuplicado,
  principalId: string,
  vinculos: Record<
    string,
    { interacoes: number; tarefas: number; oportunidades: number; negocios: number }
  > = {},
): ImpactoMesclagem {
  const duplicados = grupo.contatos.filter((c) => c.id !== principalId);
  const soma = (
    f: (v: {
      interacoes: number;
      tarefas: number;
      oportunidades: number;
      negocios: number;
    }) => number,
  ) => duplicados.reduce((t, c) => t + (vinculos[c.id] ? f(vinculos[c.id]) : 0), 0);

  const campos: (keyof ContatoDuplicavel)[] = [
    "cargo",
    "email",
    "telefone",
    "area",
    "senioridade",
    "status",
  ];
  const camposEmConflito: { campo: string; valores: string[] }[] = [];
  for (const campo of campos) {
    const valores = [
      ...new Set(
        grupo.contatos
          .map((c) => (c[campo] == null ? "" : String(c[campo]).trim()))
          .filter(Boolean),
      ),
    ];
    if (valores.length > 1) camposEmConflito.push({ campo: String(campo), valores });
  }

  return {
    principalId,
    duplicadosIds: duplicados.map((c) => c.id),
    interacoesMovidas: soma((v) => v.interacoes),
    tarefasMovidas: soma((v) => v.tarefas),
    oportunidadesMovidas: soma((v) => v.oportunidades),
    negociosMovidos: soma((v) => v.negocios),
    camposEmConflito,
  };
}

/** Contadores da fila de revisão. */
export function resumirDuplicados(grupos: GrupoDuplicado[]) {
  const porClassificacao: Record<string, number> = {};
  let contatosEnvolvidos = 0;
  for (const g of grupos) {
    porClassificacao[g.classificacao] = (porClassificacao[g.classificacao] ?? 0) + 1;
    contatosEnvolvidos += g.contatos.length;
  }
  return { grupos: grupos.length, contatosEnvolvidos, porClassificacao };
}

/**
 * Nível de confiança agregado (BI, Qualidade dos dados — 2026-08-22, pedido
 * explícito: "não sujar a métrica" e "levar direto até a inconsistência").
 * "confirmado" é o único nível com confiança suficiente para virar KPI de
 * ação imediata; "provável"/"possível" ficam juntos como "precisa revisar" —
 * nunca a mesma coisa que confirmado. "homônimo" e "não duplicado" nunca
 * entram em nenhum dos dois: são, por definição, o sistema dizendo que NÃO é
 * duplicidade (ver decisão em `classificar`, mais abaixo).
 */
export type NivelConfiancaDuplicado = "confirmado" | "possivel";

export const NIVEL_POR_CLASSIFICACAO_DUPLICADO: Record<
  ClassificacaoDuplicado,
  NivelConfiancaDuplicado | null
> = {
  confirmado: "confirmado",
  provavel: "possivel",
  possivel: "possivel",
  homonimo: null,
  nao_duplicado: null,
};

export type ResumoDuplicadosPorNivel = Record<
  NivelConfiancaDuplicado,
  { grupos: number; contatosEnvolvidos: number }
>;

/** Mesma entrada de resumirDuplicados, agregada pelos 2 níveis de confiança (fonte única — nunca duas réguas de contagem). */
export function resumirDuplicadosPorNivel(
  grupos: readonly GrupoDuplicado[],
): ResumoDuplicadosPorNivel {
  const resumo: ResumoDuplicadosPorNivel = {
    confirmado: { grupos: 0, contatosEnvolvidos: 0 },
    possivel: { grupos: 0, contatosEnvolvidos: 0 },
  };
  for (const g of grupos) {
    const nivel = NIVEL_POR_CLASSIFICACAO_DUPLICADO[g.classificacao];
    if (!nivel) continue;
    resumo[nivel].grupos++;
    resumo[nivel].contatosEnvolvidos += g.contatos.length;
  }
  return resumo;
}

// ---------------------------------------------------------------------------
// Funções e constantes compartilhadas entre content.js e background.js.
// Carregado como script clássico nos dois contextos — via content_scripts no
// manifest.json (content.js) e via importScripts() no service worker
// (background.js). Não usar import/export aqui.
//
// Régua de status/prioridade: o bloco marcado abaixo (STATUS_CONTATO:
// GENERATED) é gerado a partir da fonte única real do CRM
// (src/lib/crm/situacao.ts + constants.ts) por scripts/statusSync.ts — nunca
// editar esse trecho à mão. Depois de mudar a régua no CRM, rodar:
//   npm run sync:extension-status
// Um teste (src/lib/crm/statusSync.test.ts) falha se o bloco ficar
// defasado em relação à fonte real.
// ---------------------------------------------------------------------------

/**
 * Decodifica percent-encoding repetidamente até estabilizar (cobre encoding
 * duplicado, ex.: "%25C3%25BA" -> "%C3%BA" -> "ú"), com teto de iterações
 * contra entrada patológica. Nunca lança em `%` inválido — devolve o valor
 * como estava no ponto em que o decode falhar. MESMA implementação de
 * `src/lib/crm/linkedinIdentity.ts` (safeDecodeURIComponent) — ver
 * `linkedinIdentity.test.ts`/`linkedin-utils.test.mjs` para o teste cruzado
 * de equivalência entre as duas.
 */
function safeDecodeURIComponent(valor, maxIteracoes) {
  const limite = maxIteracoes || 5;
  let atual = valor;
  for (let i = 0; i < limite; i++) {
    let proximo;
    try {
      proximo = decodeURIComponent(atual);
    } catch {
      return atual;
    }
    if (proximo === atual) return atual;
    atual = proximo;
  }
  return atual;
}

// Hífens Unicode (copiar/colar de editores/PDFs) — U+2010 hyphen, U+2011
// non-breaking hyphen, U+2012 figure dash, U+2013 en dash, U+2014 em dash,
// U+2212 minus sign. Escapes \u explícitos (nunca caracteres literais no
// arquivo-fonte) — mesma lista de linkedinIdentity.ts.
const HIFENS_UNICODE_LINKEDIN = /[‐‑‒–—−]/g;
// Zero-width space/joiners (U+200B-U+200F), marcas de direcionamento de
// texto LTR/RTL (U+202A-U+202E), BOM (U+FEFF).
const CARACTERES_INVISIVEIS_LINKEDIN = /[​-‏‪-‮﻿]/g;
// \p{L}/\p{N} (não só [a-z0-9]) — slugs do LinkedIn podem conter acento
// (ex.: "adilson-júnior-5941b2231", caso real desta tarefa) mesmo quando
// colados sem domínio nenhum. MESMA regra de linkedinIdentity.ts.
const SLUG_ISOLADO_LINKEDIN = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;

/**
 * Aceita https://www.linkedin.com/in/<slug> (qualquer subdomínio
 * linkedin.com, com/sem protocolo, com/sem barra final/dupla, com query
 * string/fragmento/trk), slug isolado sem domínio nenhum, hífen Unicode,
 * caracteres invisíveis, formas Unicode equivalentes (NFKC) e encoding
 * simples ou duplicado — sempre com decode controlado e repetido até
 * estabilizar (`safeDecodeURIComponent` acima). Retorna a URL canônica
 * completa (`https://www.linkedin.com/in/<slug>`) em minúsculas, ou null
 * para qualquer outra seção do LinkedIn (empresa, feed, jobs, sales,
 * learning, grupos, buscas etc.) ou entrada inválida — nenhuma delas bate
 * com o padrão /in/<slug> exigido abaixo, então cai no null sem precisar de
 * uma lista de bloqueio separada.
 *
 * MESMA regra de `src/lib/crm/linkedinIdentity.ts` (normalizarUrlLinkedin) —
 * ver nota de equivalência no topo deste arquivo. Corrige a causa raiz do
 * caso real desta tarefa: um único decode (sem repetição) e sem NFKC/hífen
 * Unicode/caracteres invisíveis deixava passar variações de encoding da
 * MESMA URL como se fossem perfis diferentes.
 */
function normalizeLinkedinUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;

  let v = rawUrl.replace(CARACTERES_INVISIVEIS_LINKEDIN, "").trim();
  if (!v) return null;
  v = v.normalize("NFKC");
  v = safeDecodeURIComponent(v);
  v = v.replace(HIFENS_UNICODE_LINKEDIN, "-");

  let candidato = v;
  const semBarraFinal = candidato.replace(/\/+$/, "").replace(/^\/+/, "");
  if (!/linkedin\.com/i.test(candidato) && !/^https?:\/\//i.test(candidato)) {
    if (SLUG_ISOLADO_LINKEDIN.test(semBarraFinal)) {
      candidato = `https://www.linkedin.com/in/${semBarraFinal}`;
    } else {
      return null;
    }
  } else if (!/^https?:\/\//i.test(candidato)) {
    candidato = `https://${candidato.replace(/^\/+/, "")}`;
  }

  let url;
  try {
    url = new URL(candidato);
  } catch {
    return null;
  }

  if (!/^https?:$/.test(url.protocol)) return null;
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;

  const pathColapsado = url.pathname.replace(/\/{2,}/g, "/");
  const match = pathColapsado.match(/^\/in\/([^/]+)\/?$/i);
  if (!match || !match[1]) return null;

  const slug = safeDecodeURIComponent(match[1]).toLowerCase().trim();
  if (!slug) return null;

  return `https://www.linkedin.com/in/${slug}`;
}

/**
 * Extrai só o slug do perfil (ex.: "joao-silva"), sem protocolo, domínio,
 * query string, fragmento ou barra final — formato exigido pela coluna
 * `contatos.linkedin_normalizado` (ver migration correspondente em
 * supabase/migrations/ e docs/lista-tabelas-colunas-supabase.md). Delega toda
 * a validação para normalizeLinkedinUrl (aceita URL crua OU já normalizada) —
 * retorna null nos mesmos casos em que normalizeLinkedinUrl retorna null.
 *
 * Continua existindo separado de normalizeLinkedinUrl (que retorna a URL
 * completa) porque a coluna `contatos.linkedin` (existente, com índice único
 * em lower(linkedin)) guarda a URL inteira — só linkedin_normalizado guarda
 * o slug puro.
 */
function extrairSlugLinkedin(rawUrlOuNormalizado) {
  const normalizado = normalizeLinkedinUrl(rawUrlOuNormalizado);
  if (!normalizado) return null;
  const match = normalizado.match(/\/in\/([^/]+)\/?$/i);
  return match ? match[1] : null;
}

/**
 * Chave agressiva de comparação (sem acento/pontuação/hífen/espaço,
 * minúscula) a partir de um slug JÁ canônico — MESMA regra de
 * `linkedinIdentity.ts` (calcularChaveComparacaoSlug). Só para comparação,
 * nunca para exibição nem para gravar em `linkedin_normalizado`.
 */
function calcularChaveComparacaoSlug(slugCanonico) {
  if (!slugCanonico) return null;
  const v = slugCanonico
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  return v || null;
}

/**
 * Chave agressiva a partir de uma URL/slug BRUTO (crua) — combina
 * normalizeLinkedinUrl + extrairSlugLinkedin + calcularChaveComparacaoSlug
 * num único passo, para o chamador nunca precisar encadear os três à mão.
 * Retorna null quando a entrada não é um perfil de pessoa reconhecível.
 */
function calcularChaveAgressivaLinkedin(rawUrlOuSlug) {
  const slug = extrairSlugLinkedin(rawUrlOuSlug);
  if (!slug) return null;
  return calcularChaveComparacaoSlug(slug);
}

/**
 * Maior sub-trecho ASCII (sem acentos/caracteres não-ASCII) dentro do slug
 * canônico — usado como âncora de busca ILIKE no servidor (ver
 * `buscarContatoPorLinkedinBruto` em background.js): percent-encoding NUNCA
 * altera caracteres ASCII, só os não-ASCII, então um ILIKE por um trecho
 * puramente ASCII encontra a linha independentemente de o valor gravado
 * estar decodificado ("júnior") ou ainda percent-encoded como texto literal
 * ("j%c3%banior") — ao contrário de um ILIKE construído com o slug
 * decodificado inteiro, que só bate com a forma já decodificada (causa raiz
 * do caso real desta tarefa). MESMA regra de linkedinIdentity.ts. Retorna
 * null quando o slug não tem nenhum trecho ASCII de tamanho mínimo útil.
 */
function extrairAncoraAsciiSlug(slugCanonico, tamanhoMinimo) {
  const minimo = tamanhoMinimo || 4;
  const trechos = slugCanonico.split(/[^\x00-\x7F]+/).filter((t) => t.length >= minimo);
  if (trechos.length === 0) return null;
  return trechos.reduce((maior, atual) => (atual.length > maior.length ? atual : maior), trechos[0]);
}

/**
 * Mesma normalização de src/lib/crm/dedupe.ts (normalizeNomeChave) — remove
 * acentos, baixa a caixa, colapsa espaços. Usada para comparar o nome
 * extraído do perfil do LinkedIn com o nome de um contato já cadastrado
 * (nunca compara texto cru) — tanto no fallback de reconhecimento por
 * nome+empresa/nome-só (contato sem LinkedIn cadastrado ou com correspondência
 * fraca) quanto na checagem de divergência sobre um match por LinkedIn (ver
 * nomesMuitoDiferentesExt abaixo).
 */
function normalizeNomeChaveExt(nome) {
  if (!nome) return null;
  const v = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Mesma chave de `empresas.nome_normalizado` (coluna gerada no banco:
 * lower(trim(nome)) — ver supabase/migrations/20260706225833_*.sql). Usada
 * para casar o texto de empresa extraído do cabeçalho do perfil do LinkedIn
 * com uma empresa já cadastrada, sem duplicar a régua de normalização de
 * empresa (a mesma já usada por resolverEmpresaId, em background.js).
 */
function normalizeEmpresaChaveExt(empresa) {
  if (!empresa) return null;
  const v = empresa.trim().toLowerCase();
  return v || null;
}

/**
 * Mesma heurística de src/lib/crm/importMinimo.ts (nomesMuitoDiferentes):
 * "muito diferentes" = nenhuma palavra de 3+ letras em comum entre os dois
 * nomes. Nomes com dado insuficiente (um dos lados vazio) nunca contam como
 * divergência — falta de dado não é evidência de divergência. Usada para
 * nunca confiar cegamente num match por LinkedIn quando o slug (não único no
 * banco — ver supabase/migrations/20260710150000_*.sql) colide entre duas
 * pessoas diferentes.
 */
function nomesMuitoDiferentesExt(nomeA, nomeB) {
  const palavras = (s) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .split(/\s+/)
        .filter((p) => p.length >= 3),
    );
  const a = palavras(nomeA);
  const b = palavras(nomeB);
  if (a.size === 0 || b.size === 0) return false;
  for (const p of a) if (b.has(p)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Motor de resolução de identidade (Seções 6-9 do pedido de reconstrução da
// detecção de contatos) — MESMA regra de src/lib/crm/identidadeNome.ts,
// identidadeEmpresa.ts e linkedinResolucao.ts. Puro (nenhuma chamada de rede
// aqui); background.js só carrega os candidatos e chama resolverContatoExt.
// ---------------------------------------------------------------------------

const CONECTORES_NOME_EXT = new Set(["de", "da", "do", "dos", "das", "e"]);

/** Tokens significativos do nome (sem conectores comuns, sem tokens de 1 letra) — MESMA regra de identidadeNome.ts (tokensSignificativosNome). */
function tokensSignificativosNomeExt(nome) {
  const base = normalizeNomeChaveExt(nome);
  if (!base) return [];
  return base.split(" ").filter((t) => t.length > 1 && !CONECTORES_NOME_EXT.has(t));
}

// Títulos/credenciais puramente acadêmicos — nunca usados como sobrenome.
// Deliberadamente SEM Jr./Júnior/Filho/Neto (ver identidadeNome.ts: são
// sufixos genealógicos ambíguos que também funcionam como parte real do
// sobrenome — o caso real desta tarefa, "Adilson Júnior", tem "Júnior" como
// sobrenome de exibição, não um título a descartar).
const TITULOS_ACADEMICOS_EXT = ["ph\\.?d\\.?", "m\\.?sc\\.?", "b\\.?sc\\.?", "c\\.?sc\\.?", "mba", "pmp®?", "csc\\.?", "eng\\.?°?a?", "dra?\\."]
  .sort((a, b) => b.length - a.length);
const REGEX_TITULOS_EXT = new RegExp(`(^|[\\s,.]+)(${TITULOS_ACADEMICOS_EXT.join("|")})(?=$|[\\s,.]+)`, "giu");

/** Remove só títulos acadêmicos (MSc/MBA/PhD/Dr./Eng./PMP/CSc.) — MESMA regra de identidadeNome.ts (removerTitulosAcademicos). Nunca remove Júnior/Filho/Neto. */
function removerTitulosAcademicosExt(nome) {
  if (!nome) return null;
  const v = nome
    .normalize("NFKC")
    .replace(REGEX_TITULOS_EXT, " ")
    .replace(/\s*,\s*,+/g, ",")
    .replace(/[\s,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

/** true quando os dois nomes são EXATAMENTE o mesmo (normalização estrita, títulos acadêmicos removidos). MESMA regra de identidadeNome.ts (nomesIguais). */
function nomesIguaisExt(nomeA, nomeB) {
  const a = normalizeNomeChaveExt(removerTitulosAcademicosExt(nomeA || "") || nomeA);
  const b = normalizeNomeChaveExt(removerTitulosAcademicosExt(nomeB || "") || nomeB);
  return Boolean(a) && a === b;
}

/** Similaridade contínua (0 a 1) — proporção de tokens significativos em comum (Jaccard). MESMA regra de identidadeNome.ts (similaridadeNomes). */
function similaridadeNomesExt(nomeA, nomeB) {
  const a = new Set(tokensSignificativosNomeExt(removerTitulosAcademicosExt(nomeA || "") || nomeA));
  const b = new Set(tokensSignificativosNomeExt(removerTitulosAcademicosExt(nomeB || "") || nomeB));
  if (a.size === 0 || b.size === 0) return 0;
  let intersecao = 0;
  for (const t of a) if (b.has(t)) intersecao++;
  const uniao = a.size + b.size - intersecao;
  return uniao === 0 ? 0 : intersecao / uniao;
}

// Sufixos jurídicos comuns — removidos só na chave "solta" de empresa, nunca
// na chave estrita (normalizeEmpresaChaveExt, que espelha
// empresas.nome_normalizado). MESMA lista de identidadeEmpresa.ts.
const SUFIXOS_JURIDICOS_EXT = ["s\\.?a\\.?", "ltda\\.?", "eireli", "me", "epp", "sociedade anônima", "sociedade limitada", "inc\\.?", "corp\\.?", "corporation", "llc", "ltd\\.?", "co\\.?", "company", "group", "holding"];
const REGEX_SUFIXO_JURIDICO_EXT = new RegExp(`\\b(${SUFIXOS_JURIDICOS_EXT.join("|")})\\b\\.?\\s*$`, "gi");

/** Chave "solta" de empresa (sem pontuação/sufixo jurídico) — só sinal de pontuação, nunca decide sozinho equivalência. MESMA regra de identidadeEmpresa.ts (normalizarEmpresaChaveComparacao). */
function normalizarEmpresaChaveComparacaoExt(nome) {
  if (!nome) return null;
  // NFD + remoção de diacríticos: estava faltando aqui e existia no TS
  // (identidadeEmpresa.ts), então "Mineração" e "Mineracao" eram tratadas como
  // empresas diferentes só nesta extensão. Divergência de espelho, corrigida
  // pelo teste de equivalência de resolverContatoRobustoExt.
  let v = nome
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
  for (let i = 0; i < 3; i++) {
    const sem = v.replace(REGEX_SUFIXO_JURIDICO_EXT, "").trim();
    if (sem === v) break;
    v = sem;
  }
  v = v.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Aliases de empresa CONFIRMADOS explicitamente — vazio por padrão (nenhum
 * alias inventado; ver identidadeEmpresa.ts, ALIASES_EMPRESA_CONFIRMADOS,
 * para a mesma lista e a explicação de por que "EroBrasil"/"Ero Brasil
 * S.A."/"Ero Copper Brasil" nunca são tratados como iguais automaticamente).
 * Sincronizar manualmente com identidadeEmpresa.ts quando um alias for
 * confirmado (sem gerador automático — mesma decisão de projeto de
 * normalizeNomeChaveExt/normalizeEmpresaChaveExt acima).
 */
const ALIASES_EMPRESA_CONFIRMADOS_EXT = {};

function resolverAliasEmpresaConfirmadoExt(nome) {
  const chave = normalizarEmpresaChaveComparacaoExt(nome);
  if (!chave) return null;
  return ALIASES_EMPRESA_CONFIRMADOS_EXT[chave] || null;
}

/** Faixas de confiança — MESMA regra de linkedinResolucao.ts (FAIXAS_CONFIANCA). */
const FAIXAS_CONFIANCA_EXT = { EXATO_MIN: 95, SEGURO_MIN: 80, POSSIVEL_MIN: 40 };

function classificarNivelPorScoreExt(score) {
  if (score >= FAIXAS_CONFIANCA_EXT.EXATO_MIN) return "exato";
  if (score >= FAIXAS_CONFIANCA_EXT.SEGURO_MIN) return "seguro";
  if (score >= FAIXAS_CONFIANCA_EXT.POSSIVEL_MIN) return "possivel";
  return "nao_encontrado";
}

/**
 * Pontua UM candidato contra o perfil extraído do LinkedIn — MESMA regra de
 * linkedinResolucao.ts (pontuarCandidato). `perfil`: { slugCanonico,
 * chaveComparacao, nome, cargo, empresaTexto, empresaIdConhecido, email }.
 * `candidato`: { id, nome, cargo, linkedin, linkedinNormalizado, empresaId,
 * empresaNome, email }.
 */
function pontuarCandidatoExt(perfil, candidato) {
  const positivos = [];
  const negativos = [];

  if (perfil.slugCanonico) {
    if (candidato.linkedinNormalizado && candidato.linkedinNormalizado === perfil.slugCanonico) {
      positivos.push({ sinal: "slug_canonico_igual", pontos: 100 });
    } else {
      const slugCandidato = candidato.linkedin ? extrairSlugLinkedin(candidato.linkedin) : null;
      const chaveCandidato = slugCandidato ? calcularChaveComparacaoSlug(slugCandidato) : null;
      if (slugCandidato && slugCandidato === perfil.slugCanonico) {
        positivos.push({ sinal: "url_normalizada_igual", pontos: 95 });
      } else if (slugCandidato && perfil.chaveComparacao && chaveCandidato === perfil.chaveComparacao) {
        positivos.push({ sinal: "chave_agressiva_linkedin_igual", pontos: 95 });
      } else if (candidato.linkedinNormalizado || slugCandidato) {
        negativos.push({ sinal: "linkedin_conflitante", pontos: -100 });
      }
    }
  }

  if (perfil.email && candidato.email) {
    const a = perfil.email.trim().toLowerCase();
    const b = candidato.email.trim().toLowerCase();
    if (a && a === b) positivos.push({ sinal: "email_igual", pontos: 100 });
  }

  // Peso 55 — ajustado por teste real (ver linkedinResolucao.ts/test.ts),
  // não copiado cegamente. Com 40, nome exato + empresa normalizada exata
  // (25) nunca alcançava SEGURO_MIN (80).
  if (nomesIguaisExt(perfil.nome, candidato.nome)) {
    positivos.push({ sinal: "nome_exato", pontos: 55 });
  } else if (similaridadeNomesExt(perfil.nome, candidato.nome) >= 0.7) {
    positivos.push({ sinal: "nome_similaridade_alta", pontos: 30 });
  }

  if (perfil.empresaIdConhecido && candidato.empresaId) {
    if (perfil.empresaIdConhecido === candidato.empresaId) {
      positivos.push({ sinal: "empresa_id_confirmado", pontos: 30 });
    } else {
      negativos.push({ sinal: "empresa_divergente", pontos: -40 });
    }
  } else if (perfil.empresaTexto && candidato.empresaNome) {
    const aliasId = resolverAliasEmpresaConfirmadoExt(perfil.empresaTexto);
    const estritaA = normalizeEmpresaChaveExt(perfil.empresaTexto);
    const estritaB = normalizeEmpresaChaveExt(candidato.empresaNome);
    const soltaA = normalizarEmpresaChaveComparacaoExt(perfil.empresaTexto);
    const soltaB = normalizarEmpresaChaveComparacaoExt(candidato.empresaNome);
    if (aliasId && candidato.empresaId && aliasId === candidato.empresaId) {
      positivos.push({ sinal: "empresa_alias_confirmado", pontos: 30 });
    } else if (estritaA && estritaA === estritaB) {
      positivos.push({ sinal: "empresa_normalizada_exata", pontos: 25 });
    } else if (soltaA && soltaA === soltaB) {
      positivos.push({ sinal: "empresa_normalizada_exata", pontos: 25 });
    } else {
      negativos.push({ sinal: "empresa_divergente", pontos: -40 });
    }
  }

  if (perfil.cargo && candidato.cargo) {
    const tokensPerfil = new Set(tokensSignificativosNomeExt(perfil.cargo));
    const tokensCandidato = new Set(tokensSignificativosNomeExt(candidato.cargo));
    let comuns = 0;
    for (const t of tokensPerfil) if (tokensCandidato.has(t)) comuns++;
    if (comuns > 0) positivos.push({ sinal: "cargo_tokens_relevantes", pontos: 10 });
  }

  const score = [...positivos, ...negativos].reduce((acc, s) => acc + s.pontos, 0);
  return { candidatoId: candidato.id, score, sinaisPositivos: positivos, sinaisNegativos: negativos, nivel: classificarNivelPorScoreExt(score) };
}

/**
 * Decide o resultado final a partir de todos os candidatos pontuados — MESMA
 * regra de linkedinResolucao.ts (resolverContato). Nunca escolhe "o
 * primeiro" em empate/ambiguidade (Seção 19): só retorna um contato quando
 * exatamente 1 candidato está no nível mais alto atingido por algum
 * candidato; 2+ no mesmo nível => "ambiguous".
 */
function resolverContatoExt(perfil, candidatos) {
  const pontuacoes = candidatos.map((c) => pontuarCandidatoExt(perfil, c)).sort((a, b) => b.score - a.score);
  const porNivel = (nivel) => pontuacoes.filter((p) => p.nivel === nivel);
  const exatos = porNivel("exato");
  const seguros = porNivel("seguro");
  const possiveis = porNivel("possivel");

  if (exatos.length === 1) return { status: "exact_linkedin", contatoId: exatos[0].candidatoId, pontuacoes, conflitos: [] };
  if (exatos.length > 1) return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_EXATOS"] };
  if (seguros.length === 1) {
    const vencedor = seguros[0];
    const viaLinkedin = vencedor.sinaisPositivos.some((s) => s.sinal.indexOf("linkedin") !== -1 || s.sinal.indexOf("url_normalizada") !== -1);
    return { status: viaLinkedin ? "linkedin_and_name" : "exact_name_and_company", contatoId: vencedor.candidatoId, pontuacoes, conflitos: [] };
  }
  if (seguros.length > 1) return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_SEGUROS"] };
  if (possiveis.length === 1) return { status: "possible_match", contatoId: possiveis[0].candidatoId, pontuacoes, conflitos: [] };
  if (possiveis.length > 1) return { status: "ambiguous", contatoId: null, pontuacoes, conflitos: ["MULTIPLOS_CANDIDATOS_POSSIVEIS"] };
  return { status: "not_found", contatoId: null, pontuacoes, conflitos: [] };
}

// ---------------------------------------------------------------------------
// RESOLVEDOR ROBUSTO DE CONTATO — espelho fiel de src/lib/crm/resolverContato.ts.
//
// É ESTE que o caminho operacional usa (background.js, handleGetContact). O
// bloco anterior (pontuarCandidatoExt/resolverContatoExt, espelho de
// linkedinResolucao.ts, escala 0-100) NÃO é chamado por nenhum fluxo — só pelos
// próprios testes. Duas réguas para a mesma decisão é exatamente o que o projeto
// proíbe; a remoção do par linkedinResolucao.ts + resolverContatoExt está
// pendente de autorização (excluir arquivo relevante exige aval explícito).
//
// Por que o espelho e não um import: este arquivo é script clássico, carregado
// por content_scripts e por importScripts() no service worker — não há bundler
// nem módulos ES aqui. A garantia de que os dois lados decidem igual vem do
// teste de equivalência em src/lib/crm/resolverContato-paridade.test.ts, que
// roda ESTE arquivo num sandbox `vm` e compara caso a caso com o TS.
//
// Prefixo `rc` nos auxiliares porque as versões `...Ext` já existentes acima
// pertencem ao outro espelho e têm normalização levemente diferente (por
// exemplo, tokens sem remover pontuação). Reaproveitar as erradas quebraria a
// equivalência em silêncio.
// ---------------------------------------------------------------------------

/** normalizarNomeEstrito de identidadeNome.ts: sem acento, sem pontuação, minúsculo. */
function rcNormalizarNomeEstrito(nome) {
  if (!nome) return null;
  const base = String(nome)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  const v = base
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return v || null;
}

/** tokensSignificativosNome de identidadeNome.ts (sobre a chave ESTRITA). */
function rcTokensSignificativos(nome) {
  const base = rcNormalizarNomeEstrito(nome);
  if (!base) return [];
  return base.split(" ").filter((t) => t.length > 1 && !CONECTORES_NOME_EXT.has(t));
}

/** similaridadeNomes de identidadeNome.ts — Jaccard sobre tokens sem títulos. */
function rcSimilaridadeNomes(nomeA, nomeB) {
  const a = new Set(rcTokensSignificativos(removerTitulosAcademicosExt(nomeA || "") || nomeA));
  const b = new Set(rcTokensSignificativos(removerTitulosAcademicosExt(nomeB || "") || nomeB));
  if (a.size === 0 || b.size === 0) return 0;
  let intersecao = 0;
  for (const t of a) if (b.has(t)) intersecao++;
  const uniao = a.size + b.size - intersecao;
  return uniao === 0 ? 0 : intersecao / uniao;
}

/**
 * nomesMuitoDiferentes de identidadeNome.ts — zero token em comum, com os dois
 * lados tendo tokens. NÃO confundir com nomesMuitoDiferentesExt acima, que
 * espelha importMinimo.ts (palavras de 3+ letras) e responde diferente.
 */
function rcNomesMuitoDiferentes(nomeA, nomeB) {
  return (
    rcSimilaridadeNomes(nomeA, nomeB) === 0 &&
    rcTokensSignificativos(nomeA).length > 0 &&
    rcTokensSignificativos(nomeB).length > 0
  );
}

/** assinaturaReduzida de identidadeNome.ts — "a.silva". */
function rcAssinaturaReduzida(nome) {
  const tokens = rcTokensSignificativos(nome);
  if (tokens.length === 0) return null;
  return `${tokens[0][0]}.${tokens[tokens.length - 1]}`;
}

/** normalizeEmailChave de dedupe.ts. */
function rcNormalizarEmail(raw) {
  if (!raw) return null;
  const v = String(raw).trim().toLowerCase();
  return v || null;
}

/** normalizarTelefoneChave de resolverContato.ts — 8 últimos dígitos. */
function rcNormalizarTelefone(raw) {
  const digitos = String(raw == null ? "" : raw).replace(/\D/g, "");
  if (digitos.length < 8) return null;
  return digitos.slice(-8);
}

/** Evidencias nomeadas — MESMAS strings de resolverContato.ts. */
const RC_EVID_SLUG_EXATO = "mesmo perfil do LinkedIn (slug idêntico após normalizar)";
const RC_EVID_SLUG_EQUIVALENTE = "slug do LinkedIn equivalente (varia só acento/pontuação)";
const RC_EVID_EMAIL = "mesmo e-mail";
const RC_EVID_TELEFONE = "mesmo telefone";
const RC_EVID_NOME_EMPRESA = "mesmo nome na mesma empresa";
const RC_EVID_NOME = "mesmo nome";
const RC_EVID_ASSINATURA = "mesmo primeiro e último nome";
const RC_EVID_CARGO = "mesmo cargo";

/** Conflitos nomeados — MESMAS strings de resolverContato.ts. */
const RC_CONFLITO_NOME_DIFERENTE = "nome completamente diferente";
const RC_CONFLITO_EMAIL_DIFERENTE = "e-mail diferente";
const RC_CONFLITO_EMPRESA_DIFERENTE = "empresa diferente da cadastrada";
const RC_CONFLITO_LINKEDIN_DIFERENTE = "URL de LinkedIn diferente";

/** PESO de resolverContato.ts — qualquer mudança aqui quebra a paridade. */
const RC_PESO = {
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
 * resolverContato de src/lib/crm/resolverContato.ts, sem nenhuma consulta.
 *
 * `perfil`: { linkedin, nome, email, telefone, cargo, empresaNome }
 * `candidatos`: [{ id, nome, linkedin, linkedin_normalizado, email, telefone,
 *                  cargo, empresa_id, empresaNome }]
 *
 * Vinculação automática exige DUAS coisas: confiança alta E ausência de
 * conflito. Slug igual com nome totalmente diferente é perfil reciclado ou
 * colagem errada — vincular sobrescreveria a pessoa errada.
 */
function resolverContatoRobustoExt(perfil, candidatos) {
  const vazio = { confianca: "nao_encontrado", contatoId: null, candidatos: [], exigeConfirmacao: false };
  const lista = Array.isArray(candidatos) ? candidatos : [];
  if (!lista.length) return vazio;

  const obsSlug = extrairSlugLinkedin(perfil.linkedin);
  const obsSlugChave = obsSlug ? calcularChaveComparacaoSlug(obsSlug) : null;
  const obsEmail = rcNormalizarEmail(perfil.email);
  const obsTelefone = rcNormalizarTelefone(perfil.telefone);
  const obsNome = rcNormalizarNomeEstrito(perfil.nome);
  const obsAssinatura = rcAssinaturaReduzida(perfil.nome);
  const obsEmpresa = normalizarEmpresaChaveComparacaoExt(perfil.empresaNome);
  const obsCargo = normalizarEmpresaChaveComparacaoExt(perfil.cargo);

  const avaliados = [];

  for (const c of lista) {
    const evidencias = [];
    const conflitos = [];
    let score = 0;

    const candSlug = extrairSlugLinkedin(c.linkedin_normalizado || c.linkedin);
    if (obsSlug && candSlug) {
      if (obsSlug === candSlug) {
        evidencias.push(RC_EVID_SLUG_EXATO);
        score = Math.max(score, RC_PESO.slugExato);
      } else {
        const candChave = calcularChaveComparacaoSlug(candSlug);
        if (obsSlugChave && candChave && obsSlugChave === candChave) {
          evidencias.push(RC_EVID_SLUG_EQUIVALENTE);
          score = Math.max(score, RC_PESO.slugChaveComparacao);
        }
      }
    }

    const candEmail = rcNormalizarEmail(c.email);
    if (obsEmail && candEmail && obsEmail === candEmail) {
      evidencias.push(RC_EVID_EMAIL);
      score = Math.max(score, RC_PESO.email);
    }

    const candTelefone = rcNormalizarTelefone(c.telefone);
    if (obsTelefone && candTelefone && obsTelefone === candTelefone) {
      evidencias.push(RC_EVID_TELEFONE);
      score = Math.max(score, RC_PESO.telefone);
    }

    const candNome = rcNormalizarNomeEstrito(c.nome);
    const mesmoNome = Boolean(obsNome && candNome && obsNome === candNome);
    const candEmpresa = normalizarEmpresaChaveComparacaoExt(c.empresaNome);
    if (mesmoNome && obsEmpresa && candEmpresa && obsEmpresa === candEmpresa) {
      evidencias.push(RC_EVID_NOME_EMPRESA);
      score = Math.max(score, RC_PESO.nomeMaisEmpresa);
    } else if (mesmoNome) {
      evidencias.push(RC_EVID_NOME);
      score = Math.max(score, RC_PESO.similaridadeNome);
    } else {
      const candAssinatura = rcAssinaturaReduzida(c.nome);
      if (obsAssinatura && candAssinatura && obsAssinatura === candAssinatura) {
        evidencias.push(RC_EVID_ASSINATURA);
        score = Math.max(score, RC_PESO.nomeAssinatura);
      } else {
        const sim = rcSimilaridadeNomes(perfil.nome, c.nome);
        if (sim >= 0.7) {
          evidencias.push(`nome ${Math.round(sim * 100)}% similar`);
          score = Math.max(score, RC_PESO.similaridadeNome * sim);
        }
      }
    }

    const candCargo = normalizarEmpresaChaveComparacaoExt(c.cargo);
    if (evidencias.length && obsCargo && candCargo && obsCargo === candCargo) {
      evidencias.push(RC_EVID_CARGO);
      score = Math.min(1, score + RC_PESO.cargoIgual);
    }

    if (evidencias.length) {
      if (perfil.nome && c.nome && rcNomesMuitoDiferentes(perfil.nome, c.nome)) {
        conflitos.push(RC_CONFLITO_NOME_DIFERENTE);
      }
      if (obsEmail && candEmail && obsEmail !== candEmail) conflitos.push(RC_CONFLITO_EMAIL_DIFERENTE);
      if (obsEmpresa && candEmpresa && obsEmpresa !== candEmpresa) {
        conflitos.push(RC_CONFLITO_EMPRESA_DIFERENTE);
      }
      if (obsSlug && candSlug && obsSlug !== candSlug) conflitos.push(RC_CONFLITO_LINKEDIN_DIFERENTE);
      avaliados.push({ contatoId: c.id, nome: c.nome, score, evidencias, conflitos });
    }
  }

  if (!avaliados.length) return vazio;

  avaliados.sort((a, b) => b.score - a.score);
  let topo = avaliados[0];

  const empatados = avaliados.filter((a) => Math.abs(a.score - topo.score) < 0.05);
  if (empatados.length > 1) {
    // Única exceção ao empate: dois candidatos empatados por um sinal que os
    // dois compartilham (o mesmo slug — a coluna não tem índice único e colide
    // de verdade), e só UM deles com o nome exatamente igual. Nome parecido
    // não conta. MESMA regra de resolverContato.ts.
    const comNomeExato = avaliados.filter(
      (c) =>
        Math.abs(c.score - topo.score) < 0.05 &&
        (c.evidencias.indexOf(RC_EVID_NOME) !== -1 ||
          c.evidencias.indexOf(RC_EVID_NOME_EMPRESA) !== -1),
    );
    if (comNomeExato.length !== 1) {
      return { confianca: "ambiguo", contatoId: null, candidatos: avaliados, exigeConfirmacao: true };
    }
    topo = comNomeExato[0];
  }

  if (topo.conflitos.length > 0) {
    return {
      confianca: topo.score >= RC_PESO.slugChaveComparacao ? "provavel" : "possivel",
      contatoId: null,
      candidatos: avaliados,
      exigeConfirmacao: true,
    };
  }

  if (topo.score >= RC_PESO.slugChaveComparacao) {
    return { confianca: "confirmado", contatoId: topo.contatoId, candidatos: avaliados, exigeConfirmacao: false };
  }
  if (topo.score >= 0.7) {
    return { confianca: "provavel", contatoId: null, candidatos: avaliados, exigeConfirmacao: true };
  }
  return { confianca: "possivel", contatoId: null, candidatos: avaliados, exigeConfirmacao: true };
}

/**
 * vinculoAutomaticoPermitido de resolverContato.ts — a política de "posso
 * vincular sem perguntar?" mora no domínio, não aqui, porque CRM e extensão
 * gravam no mesmo Supabase.
 *
 * O caso que justifica ela existir: mesmo LinkedIn, empresa diferente da
 * cadastrada = troca de emprego, não outra pessoa. Barrar aí obrigaria o
 * operador a reconfirmar todo contato que mudou de empresa. Nome completamente
 * diferente barra sempre.
 */
function rcVinculoAutomaticoPermitido(res) {
  if (res.confianca === "confirmado") return true;
  if (res.confianca !== "provavel") return false;
  if (res.candidatos.length !== 1) return false;
  const unico = res.candidatos[0];
  if (unico.conflitos.indexOf(RC_CONFLITO_NOME_DIFERENTE) !== -1) return false;
  return unico.evidencias.some((e) => e.indexOf("LinkedIn") !== -1);
}

// STATUS_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/situacao.ts
// (STATUS_ABORDAGEM_OFICIAIS/STATUS_ABORDAGEM_ALIASES) e constants.ts
// (PRIORIDADE_CONTATO), a fonte única real do CRM. Para atualizar, edite
// esses arquivos e rode: npm run sync:extension-status
const STATUS_OFICIAIS = [
  "Não abordado",
  "Convite enviado",
  "Conectado",
  "Não aceitou",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  "Em conversa",
  "E-mail enviado",
  "Apresentação enviada",
  "Follow-up necessário",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Perdido",
  "Cliente",
];
const PRIORIDADE_OFICIAIS = [
  "Alta",
  "Média",
  "Baixa",
  "Descartar",
];
const STATUS_ALIASES_NORMALIZACAO = {
  "Não abordado": ["Não abordado","Não iniciado","Iniciado","A iniciar","Sem abordagem","Não abordado/iniciado"],
  "Convite enviado": ["Convite enviado","Convite enviado/conectado","Convites enviados"],
  "Conectado": ["Conectado","Conexão aceita","Convite aceito","Conectado aguardando mensagem"],
  "Não aceitou": ["Não aceitou","Nao aceitou","Convite não aceito","Convite recusado","Ainda não aceitou"],
  "1º MENSAGEM ENVIADA": ["1º MENSAGEM ENVIADA","Mensagem enviada","Enviado","Mensagem enviada LinkedIn","Mensagens enviadas"],
  "2º MENSAGEM ENVIADA": ["2º MENSAGEM ENVIADA","Segunda mensagem enviada","2a mensagem enviada","Segunda mensagem","Follow-up de mensagem enviado"],
  "Respondeu": ["Respondeu","Respondido","Respondeu LinkedIn"],
  "Em conversa": ["Em conversa"],
  "E-mail enviado": ["E-mail enviado","Email enviado"],
  "Apresentação enviada": ["Apresentação enviada","Apresentacao enviada"],
  "Follow-up necessário": ["Follow-up necessário","Follow-up necessario","Follow up necessario","Follow up","Follow-up"],
  "Reunião agendada": ["Reunião agendada","Reuniao agendada"],
  "Reunião realizada": ["Reunião realizada","Reuniao realizada"],
  "Oportunidade criada": ["Oportunidade criada"],
  "Perdido": ["Perdido","Fechado — Perdido","Fechado - Perdido","Cliente recusou","Oportunidade perdida","Sem interesse","Não tem interesse","Não têm interesse","Não possui interesse","Não demonstrou interesse","Sem fit","Fora do perfil","Sem aderência","Sem sinergia"],
  "Cliente": ["Cliente","Ganho","Fechado — Ganho","Fechado - Ganho"],
};
const MOTIVOS_PERDA = [
  "sem_fit",
  "sem_interesse",
  "sem_resposta",
  "concorrente",
  "orcamento_cancelado",
  "projeto_suspenso",
  "saiu_da_empresa",
  "nao_e_decisor",
  "solucao_interna",
  "outro",
];
const MOTIVO_PERDA_LABEL = {
  "sem_fit": "Sem fit",
  "sem_interesse": "Sem interesse",
  "sem_resposta": "Sem resposta",
  "concorrente": "Optou por concorrente",
  "orcamento_cancelado": "Orçamento cancelado ou indisponível",
  "projeto_suspenso": "Projeto suspenso ou adiado",
  "saiu_da_empresa": "Contato deixou a empresa",
  "nao_e_decisor": "Não é o decisor",
  "solucao_interna": "Solução desenvolvida internamente",
  "outro": "Outro",
};
// STATUS_CONTATO:GENERATED:END

// AREA_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/constants.ts
// (AREAS) e src/lib/crm/areaClassifier.ts (dicionário multilíngue), a
// fonte única real do CRM. Para atualizar, edite esses arquivos e rode:
// npm run sync:extension-area
const AREAS_OFICIAIS = [
  "Operações",
  "Planejamento",
  "Engenharia",
  "Projetos",
  "TI/Inovação",
  "Melhoria Contínua/Excelência Operacional",
  "Outro",
];
const AREA_TERMOS = {
  "Operações": ["gerente operacional","gerente de operações","gerente de operacoes","diretor de operações","diretor de operacoes","diretora de operações","superintendente de operações","superintendente de operacoes","supervisor operacional","supervisora operacional","gerente de operaciones","director de operaciones","directora de operaciones","supervisor de operaciones","supervisora de operaciones","operations manager","chief operating officer","production manager","plant manager","operações","operacoes","operação","operacao","operations","operaciones","produção","producao","producción","produccion","production","mina","minas","mine","mining","planta","plant","beneficiamento","processing","coo","manutenção","manutencao","confiabilidade","logística","logistica","suprimentos","cadeia de suprimentos","serviços técnicos","servicos tecnicos","compras","supply","mantenimiento","confiabilidad","logística de","abastecimiento","cadena de suministro","servicios técnicos","servicios tecnicos","maintenance","reliability","logistics","supply chain","procurement","technical services"],
  "Planejamento": ["planejamento estratégico","planejamento estrategico","planejamento operacional","planejamento integrado","planificación estratégica","planificacion estrategica","planificación operacional","planificacion operacional","planeamiento estratégico","planeamiento estrategico","strategic planning","operational planning","business planning","integrated planning","capacity planning","demand planning","planejamento","planificación","planificacion","planeamiento","planning","planner","s&op","sop","pcp","programação","programacao","scheduling","forecast"],
  "Engenharia": ["engenharia industrial","engenharia de processos","engenharia mecânica","engenharia mecanica","engenharia elétrica","engenharia eletrica","ingeniería industrial","ingenieria industrial","ingeniería de procesos","ingenieria de procesos","process engineer","mechanical engineer","electrical engineer","industrial engineer","engenharia","ingeniería","ingenieria","engineering","engenheiro","engenheira","ingeniero","ingeniera","engineer","geotecnia","geologia","metalurgia","metallurgical","metallurgy","mecânica","mecanica","elétrica","eletrica","civil"],
  "Projetos": ["gerente de projetos","gestão de projetos","gestao de projetos","diretor de projetos","diretora de projetos","coordenador de projetos","coordenadora de projetos","engenheiro de projetos","engenheira de projetos","implantação","implantacao","planejamento de projetos","controle de projetos","escritório de projetos","escritorio de projetos","gerente de proyectos","gestión de proyectos","gestion de proyectos","director de proyectos","directora de proyectos","jefe de proyectos","jefa de proyectos","coordinador de proyectos","coordinadora de proyectos","ingeniero de proyectos","ingeniera de proyectos","control de proyectos","oficina de proyectos","project manager","project management","project director","head of projects","project coordinator","project engineer","project controls","program manager","programme manager","project controls manager","pmo","capex","portfolio","portfólio","expansao","expansão","ramp-up","rampup","capital projects","projeto","proyecto","project","projects","proyectos"],
  "TI/Inovação": ["tecnologia da informação","tecnologia da informacao","transformação digital","transformacao digital","tecnología de la información","tecnologia de la informacion","transformación digital","transformacion digital","information technology","it manager","digital transformation","ti","it","tecnologia","tecnología","technology","inovação","inovacao","innovación","innovacion","innovation","dados","datos","data","analytics","sistemas","systems","software","informática","informatica","bi","erp","sap","inteligência artificial","inteligencia artificial","artificial intelligence","automação","automacao","automatización","automatizacion","automation","cibersegurança","ciberseguranca","ciberseguridad","cybersecurity"],
  "Melhoria Contínua/Excelência Operacional": ["melhoria contínua","melhoria continua","excelência operacional","excelencia operacional","processos de melhoria","mejora continua","excelencia operativa","continuous improvement","operational excellence","business excellence","process improvement","lean","six sigma","kaizen","produtividade","productividad","productivity","otimização","otimizacao","optimización","optimizacion","optimization","eficiência operacional","eficiencia operacional","efficiency","qualidade","quality","processos","procesos","performance operacional","performance operativa","operational performance"],
};
// AREA_CONTATO:GENERATED:END

function isStatusOficial(status) {
  return STATUS_OFICIAIS.includes(status);
}

function isPrioridadeOficial(prioridade) {
  return PRIORIDADE_OFICIAIS.includes(prioridade);
}

function isAreaOficial(area) {
  return AREAS_OFICIAIS.includes(area);
}

/**
 * Mesma normalização de src/lib/crm/areaClassifier.ts (normalizarTextoProfissional)
 * — minúsculas, sem acento, pontuação irrelevante removida, espaços colapsados.
 * Escrita à mão aqui (não há bundler na extensão para importar a função real).
 */
function normalizarTextoProfissionalExt(texto) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s&/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pesoPorTamanhoExt(termo) {
  const palavras = termo.trim().split(/\s+/).length;
  if (palavras >= 3) return 0.95;
  if (palavras === 2) return 0.75;
  return 0.5;
}

function termoApareceExt(textoNormalizado, termo) {
  if (termo.includes(" ") || termo.length > 4) return textoNormalizado.includes(termo);
  const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(textoNormalizado);
}

/**
 * Sugestão de área a partir do cargo — mesmo dicionário e mesmo critério de
 * peso (expressão completa > composta > isolada) de inferirAreaPorCargo em
 * src/lib/crm/areaClassifier.ts, simplificado para só cargo (a extensão só
 * precisa sugerir, quem decide de fato é sempre o cargo salvo no CRM). Nunca
 * chama API externa; roda 100% local, sobre AREA_TERMOS (gerado). Retorna
 * "Outro" quando nenhum termo aparece — nunca inventa uma área real sem indício.
 */
function sugerirAreaPorCargo(cargo) {
  if (!cargo || !cargo.trim()) return "Outro";
  const texto = normalizarTextoProfissionalExt(cargo);
  let melhorArea = null;
  let melhorScore = 0;
  for (const area of Object.keys(AREA_TERMOS)) {
    for (const termo of AREA_TERMOS[area]) {
      const termoNormalizado = normalizarTextoProfissionalExt(termo);
      if (!termoApareceExt(texto, termoNormalizado)) continue;
      const score = pesoPorTamanhoExt(termo);
      if (score > melhorScore) {
        melhorScore = score;
        melhorArea = area;
      }
    }
  }
  return melhorArea || "Outro";
}

// Mesma normalização de chave de situacao.ts (normalizarChave) — remove
// acentos, baixa a caixa, colapsa espaços — para o mapa de aliases abaixo
// reconhecer variações de grafia (não só a grafia antiga exata).
function normalizarChaveStatus(v) {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const STATUS_ALIASES_MAP = new Map();
for (const oficial of Object.keys(STATUS_ALIASES_NORMALIZACAO)) {
  for (const variante of STATUS_ALIASES_NORMALIZACAO[oficial]) {
    STATUS_ALIASES_MAP.set(normalizarChaveStatus(variante), oficial);
  }
}

/**
 * Normaliza um status de contato (qualquer grafia/variação conhecida) para o
 * valor oficial — mesma régua e mesmo fallback de situacao.ts:
 * normalizarStatusAbordagem (valor vazio/desconhecido cai em "Não abordado").
 * Usar quando o valor ainda não é garantidamente um status já validado (ex.:
 * dado importado) — para status já salvo no CRM, ver normalizarStatusParaExibicao.
 */
function normalizarStatusAbordagem(status) {
  if (!status) return "Não abordado";
  const chave = normalizarChaveStatus(status);
  if (!chave) return "Não abordado";
  return STATUS_ALIASES_MAP.get(chave) || "Não abordado";
}

/** Resolve o status ATUAL de exibição de um contato JÁ CADASTRADO no CRM — se vier
 * uma grafia antiga/variação conhecida (banco ainda não migrado), mostra/realça
 * como o nome novo equivalente, SEM alterar o dado salvo. Diferente de
 * normalizarStatusAbordagem: nunca coage um valor desconhecido para "Não
 * abordado" (um status real, só não reconhecido pela lista de aliases, deve
 * continuar aparecendo como está — nunca mentir que o contato "não foi abordado"). */
function normalizarStatusParaExibicao(status) {
  if (!status) return status;
  const chave = normalizarChaveStatus(status);
  return STATUS_ALIASES_MAP.get(chave) || status;
}

/**
 * Mesma regra do CRM principal (situacao.ts: isAbordado) — qualquer status
 * diferente de "Não abordado" conta como abordagem comercial já iniciada.
 */
function statusIndicaAbordagem(status) {
  return status !== "Não abordado";
}

/** "YYYY-MM-DD" de hoje em fuso LOCAL — mesma implementação de atividades.ts (hojeISO).
 * Nunca usar toISOString() aqui: ele converte para UTC e erra a data perto da
 * virada do dia no fuso do usuário (ex.: 22h no Brasil já é o dia seguinte em UTC). */
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Soma dias a uma data "YYYY-MM-DD" em fuso local, sem tocar em nenhum Date externo
 * (o Date criado aqui é local à função). Mesma implementação de atividades.ts (somarDias). */
function somarDias(dataISO, dias) {
  const [y, m, d] = dataISO.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

// CADENCIA_CONTATO:GENERATED:START
// Não editar manualmente — gerado a partir de src/lib/crm/atividades.ts
// (STATUS_COM_CADENCIA_AUTOMATICA, calcularProximoFollowupPorStatus,
// getRotuloReagendarCadencia), a fonte única real do CRM. Para atualizar,
// edite esse arquivo e rode: npm run sync:extension-cadencia
const STATUS_COM_CADENCIA_AUTOMATICA = [
  "Convite enviado",
  "Não aceitou",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
];
const DIAS_CADENCIA_POR_STATUS = {
  "Convite enviado": 2,
  "Não aceitou": 7,
  "1º MENSAGEM ENVIADA": 7,
  "2º MENSAGEM ENVIADA": 7,
};
const ROTULO_REAGENDAR_POR_STATUS = {
  "Convite enviado": "Ainda não aceitou — reagendar +2 dias",
  "Não aceitou": "Ainda não aceitou — reagendar +7 dias",
  "1º MENSAGEM ENVIADA": "Ainda sem resposta — reagendar +7 dias",
  "2º MENSAGEM ENVIADA": "Ainda sem resposta — reagendar +7 dias",
};
// CADENCIA_CONTATO:GENERATED:END

/**
 * proximo_followup calculado a partir do novo status — mesma régua de
 * atividades.ts (calcularProximoFollowupPorStatus), agora lendo a tabela
 * GERADA acima em vez de prazos redigitados. null quando o status não define
 * regra automática — a MAIORIA dos status oficiais cai aqui (não é "não
 * mexer": ver aplicarRegraFollowupPorStatus abaixo, que decide o que fazer
 * com esse null).
 *
 * Os prazos eram escritos à mão aqui e já tinham divergido: "Não aceitou"
 * estava na cadência do CRM (+7 dias) e faltava nesta lista, então mudar o
 * status por aqui não agendava nada — e ainda limpava o follow-up quando o
 * status anterior estava na cadência. O contato sumia de Atividades.
 */
function calcularProximoFollowupPorStatus(status, dataBaseISO) {
  const dias = DIAS_CADENCIA_POR_STATUS[status];
  if (typeof dias !== "number") return null;
  return somarDias(dataBaseISO || hojeISO(), dias);
}

/**
 * Mesma decisão de atividades.ts: aplicarRegraFollowupPorStatus. Retorna:
 * - uma data "YYYY-MM-DD": o novo status entrou na cadência automática.
 * - null: o novo status NÃO tem cadência automática, mas o status ANTERIOR
 *   estava nela — limpa o campo em vez de deixar a data da etapa anterior.
 * - undefined: nenhum dos dois casos acima — não mexe no campo (preserva
 *   qualquer data definida manualmente pelo usuário/tarefa).
 */
function aplicarRegraFollowupPorStatus(statusAnterior, novoStatus, dataBaseISO) {
  const novoFollowup = calcularProximoFollowupPorStatus(novoStatus, dataBaseISO);
  if (novoFollowup) return novoFollowup;
  if (statusAnterior && STATUS_COM_CADENCIA_AUTOMATICA.includes(statusAnterior)) return null;
  return undefined;
}

/**
 * Rótulo do botão de reagendamento manual — mesma implementação de
 * atividades.ts: getRotuloReagendarCadencia. Mantém o status atual, só
 * empurra proximo_followup para frente (calculado de novo a partir de hoje).
 * null quando o status não pertence à cadência automática (não faz sentido
 * reagendar — não inventa prazo para status fora da régua oficial).
 */
function getRotuloReagendarCadencia(status) {
  return ROTULO_REAGENDAR_POR_STATUS[status] || null;
}

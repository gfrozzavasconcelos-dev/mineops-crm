// ---------------------------------------------------------------------------
// simul8-filtro.js — classificação de cargos para a oferta do SIMUL8.
//
// Lógica PURA e determinística: recebe texto de cargo, devolve veredito
// (Incluído / Excluído / Revisar) com os termos que casaram e o motivo. Sem
// `chrome.*`, sem rede, sem IA — auditável linha a linha.
//
// As listas de termos ficam TODAS em SIMUL8_TERMOS_PADRAO, para manutenção
// futura sem tocar na lógica. O usuário pode sobrepor as listas pelo painel; a
// função de classificação aceita a configuração por parâmetro.
//
// Script clássico (sem import/export), mesma convenção de scraper-core.js.
// ---------------------------------------------------------------------------

/**
 * Configuração editável. Agrupada por tema só para leitura humana — a
 * classificação usa as listas achatadas.
 */
const SIMUL8_TERMOS_PADRAO = {
  inclusao: {
    "Gestão e liderança": [
      "diretor",
      "diretora",
      "director",
      "head",
      "gerente",
      "manager",
      "coordenador",
      "coordenadora",
      "coordinator",
      "supervisor",
      "supervisora",
      "líder",
      "lider",
      "lead",
    ],
    "Engenharia e processos": [
      "engenheiro",
      "engenheira",
      "engineer",
      "engenharia",
      "engineering",
      "processos",
      "process",
      "process engineer",
      "engenharia de processos",
      "process engineering",
      "produção",
      "production",
      "manufacturing",
      "manufatura",
      "industrial",
      "engenharia industrial",
      "industrial engineering",
      "engenharia de produção",
      "production engineering",
    ],
    "Operações e melhoria": [
      "operações",
      "operacoes",
      "operations",
      "operacional",
      "operational",
      "excelência operacional",
      "excelencia operacional",
      "operational excellence",
      "melhoria contínua",
      "melhoria continua",
      "continuous improvement",
      "lean",
      "six sigma",
      "wcm",
      "produtividade",
      "performance industrial",
      "transformação operacional",
      "transformacao operacional",
    ],
    "Logística e cadeia de suprimentos": [
      "logística",
      "logistica",
      "logistics",
      "supply chain",
      "cadeia de suprimentos",
      "intralogística",
      "intralogistica",
      "armazenagem",
      "warehouse",
      "transportation",
      "transportes",
      "distribuição",
      "distribuicao",
      "distribution",
    ],
    "Planejamento, simulação e otimização": [
      "planejamento",
      "planning",
      "pcp",
      "planejamento de produção",
      "planejamento da produção",
      "production planning",
      "capacidade",
      "capacity",
      "capacity planning",
      "simulação",
      "simulacao",
      "simulation",
      "modelagem",
      "modeling",
      "modelling",
      "otimização",
      "otimizacao",
      "optimization",
      "pesquisa operacional",
      "operations research",
      "digital twin",
      "gêmeo digital",
      "gemeo digital",
    ],
    "Áreas técnicas relacionadas": [
      "manutenção",
      "manutencao",
      "maintenance",
      "confiabilidade",
      "reliability",
      "qualidade",
      "quality",
      "projetos",
      "projects",
      "project",
      "automação",
      "automacao",
      "automation",
      "indústria 4.0",
      "industria 4.0",
      "industry 4.0",
      "transformação digital",
      "transformacao digital",
      "digital transformation",
    ],
  },
  exclusao: {
    "Pessoas e jurídico": [
      "recursos humanos",
      "human resources",
      "rh",
      "recrutamento",
      "recruiter",
      "talent acquisition",
      "departamento pessoal",
      "people",
      "people and culture",
      "jurídico",
      "juridico",
      "legal",
      "advogado",
      "advogada",
    ],
    "Marketing e comunicação": [
      "marketing",
      "comunicação",
      "comunicacao",
      "social media",
      "relações públicas",
      "relacoes publicas",
    ],
    Comercial: ["vendas", "sales", "comercial", "representante comercial", "business development"],
    "Financeiro e administrativo": [
      "financeiro",
      "finance",
      "contabilidade",
      "accounting",
      "fiscal",
      "administrativo",
      "administrative",
      "secretaria",
      "secretário",
      "secretária",
      "atendimento",
      "customer service",
      "customer success",
      "recepcionista",
    ],
    "Baixa senioridade": [
      "estagiário",
      "estagiaria",
      "estagiária",
      "intern",
      "aprendiz",
      "trainee",
      "estudante",
      "student",
      "auxiliar",
      "assistente",
    ],
  },
};

/** Vereditos possíveis — nunca inventar outro valor. */
const SIMUL8_VEREDITOS = { INCLUIDO: "Incluído", EXCLUIDO: "Excluído", REVISAR: "Revisar" };

/**
 * Normaliza o texto do cargo para comparação. O cargo ORIGINAL nunca é alterado
 * — ele é preservado para exportação; esta forma serve só para casar termos.
 *
 * Minúsculas, sem acento, sem caracteres especiais (viram espaço, para não colar
 * palavras vizinhas) e sem espaço duplicado. O ponto de "indústria 4.0" é
 * preservado de propósito, senão "4.0" viraria "4 0" e o termo nunca casaria.
 */
function simul8Normalizar(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Achata a configuração agrupada numa lista única de termos normalizados. */
function simul8AchatarTermos(grupos) {
  const saida = [];
  const vistos = new Set();
  const adicionar = (t) => {
    const n = simul8Normalizar(t);
    if (!n || vistos.has(n)) return;
    vistos.add(n);
    saida.push(n);
  };
  if (Array.isArray(grupos)) grupos.forEach(adicionar);
  else if (grupos && typeof grupos === "object") {
    for (const lista of Object.values(grupos)) (lista || []).forEach(adicionar);
  }
  // Mais longo primeiro: assim "engenharia de processos" é reportado no lugar de
  // só "processos" quando os dois casam, o que deixa o motivo mais informativo.
  return saida.sort((a, b) => b.length - a.length);
}

/**
 * O termo aparece no texto como PALAVRA/EXPRESSÃO completa?
 *
 * Nunca `includes`: "rh" não pode casar dentro de "trabalho", nem "lead" dentro
 * de "leadership". Usa limite de palavra próprio, porque `\b` do JS não trata
 * bem os dígitos/ponto de "industria 4.0".
 */
function simul8ContemTermo(textoNormalizado, termoNormalizado) {
  if (!textoNormalizado || !termoNormalizado) return false;
  const escapado = termoNormalizado.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Fronteira: início/fim do texto ou qualquer caractere que não seja
  // letra/dígito. Cobre "gerente," "gerente." "(gerente)" etc.
  const padrao = new RegExp(`(^|[^a-z0-9])${escapado}([^a-z0-9]|$)`);
  return padrao.test(textoNormalizado);
}

/** Todos os termos da lista que aparecem no texto, sem repetir sobreposição. */
function simul8TermosEncontrados(textoNormalizado, termos) {
  const achados = [];
  for (const termo of termos) {
    if (!simul8ContemTermo(textoNormalizado, termo)) continue;
    // Evita reportar "processos" quando "engenharia de processos" já foi achado.
    if (achados.some((a) => a.includes(termo))) continue;
    achados.push(termo);
  }
  return achados;
}

/**
 * Cargo genérico demais para decidir com segurança. Só entra aqui o que não
 * casou NENHUM termo — cargo com termo de inclusão nunca é "genérico".
 */
function simul8CargoIndeterminado(textoNormalizado) {
  if (!textoNormalizado) return true;
  if (textoNormalizado.length < 3) return true;
  const genericos = new Set([
    "cargo nao informado",
    "nao informado",
    "sem cargo",
    "n a",
    "na",
    "profissional",
    "colaborador",
    "colaboradora",
    "funcionario",
    "funcionaria",
    "membro",
    "consultor",
    "consultora",
    "especialista",
    "analista",
    "linkedin member",
    "membro do linkedin",
  ]);
  return genericos.has(textoNormalizado);
}

/**
 * Classifica um cargo. Retorna sempre um veredito, nunca lança.
 *
 * Regras (exatamente as especificadas):
 *  - Incluído: tem termo de inclusão E não tem termo de exclusão.
 *  - Excluído: tem termo de exclusão E nenhum de inclusão; ou não tem relação
 *    nenhuma com as áreas de interesse.
 *  - Revisar: tem os dois tipos ao mesmo tempo; ou cargo vazio/incompleto/
 *    genérico demais para decidir com segurança.
 */
function simul8ClassificarCargo(cargoOriginal, config) {
  const termosInclusao = simul8AchatarTermos(
    (config && config.inclusao) || SIMUL8_TERMOS_PADRAO.inclusao,
  );
  const termosExclusao = simul8AchatarTermos(
    (config && config.exclusao) || SIMUL8_TERMOS_PADRAO.exclusao,
  );

  const original = String(cargoOriginal == null ? "" : cargoOriginal).trim();
  const normalizado = simul8Normalizar(original);

  const inclusao = simul8TermosEncontrados(normalizado, termosInclusao);
  const exclusao = simul8TermosEncontrados(normalizado, termosExclusao);

  const base = { cargoOriginal: original, cargoNormalizado: normalizado, inclusao, exclusao };

  if (!normalizado) {
    return {
      ...base,
      resultado: SIMUL8_VEREDITOS.REVISAR,
      motivo: "cargo não informado — precisa de revisão manual",
    };
  }

  if (inclusao.length && exclusao.length) {
    return {
      ...base,
      resultado: SIMUL8_VEREDITOS.REVISAR,
      motivo: `termos conflitantes — inclusão: ${inclusao.join(", ")}; exclusão: ${exclusao.join(", ")}`,
    };
  }

  if (inclusao.length) {
    return {
      ...base,
      resultado: SIMUL8_VEREDITOS.INCLUIDO,
      motivo: `termo de inclusão encontrado — ${inclusao.join("; ")}`,
    };
  }

  if (exclusao.length) {
    return {
      ...base,
      resultado: SIMUL8_VEREDITOS.EXCLUIDO,
      motivo: `termo de exclusão encontrado — ${exclusao.join("; ")}`,
    };
  }

  // Nenhum termo casou: só é "Revisar" quando o cargo é genérico/indeterminado.
  // Cargo específico e sem relação alguma com as áreas de interesse é Excluído.
  if (simul8CargoIndeterminado(normalizado)) {
    return {
      ...base,
      resultado: SIMUL8_VEREDITOS.REVISAR,
      motivo: "cargo genérico ou incompleto — não dá para decidir com segurança",
    };
  }
  return {
    ...base,
    resultado: SIMUL8_VEREDITOS.EXCLUIDO,
    motivo: "sem relação com as áreas de interesse do SIMUL8",
  };
}

/**
 * Classifica um lote de perfis, anexando o veredito a cada um. Erro em um perfil
 * nunca interrompe o lote — ele vira Revisar com o motivo do erro registrado.
 */
function simul8ClassificarLote(perfis, config) {
  const saida = [];
  const resumo = { total: 0, incluidos: 0, excluidos: 0, revisar: 0, erros: 0 };
  for (const p of perfis || []) {
    resumo.total++;
    let entrada;
    try {
      // A CÓPIA do perfil também vai dentro do try: um `{ ...p }` dispara
      // getters, e se um deles quebrar (objeto malformado, proxy) o lote inteiro
      // cairia — que é justamente o que este bloco existe para evitar. Ler o
      // cargo e copiar o perfil são as duas operações capazes de lançar.
      const filtro = simul8ClassificarCargo(p && p.cargo, config);
      entrada = { ...p, filtro };
    } catch (err) {
      resumo.erros++;
      // Nada de `p` é relido aqui — nem por spread.
      entrada = {
        nome: "",
        cargo: "",
        filtro: {
          cargoOriginal: "",
          cargoNormalizado: "",
          inclusao: [],
          exclusao: [],
          resultado: SIMUL8_VEREDITOS.REVISAR,
          motivo: `falha ao analisar o cargo: ${String((err && err.message) || err)}`,
        },
      };
    }
    const r = entrada.filtro.resultado;
    if (r === SIMUL8_VEREDITOS.INCLUIDO) resumo.incluidos++;
    else if (r === SIMUL8_VEREDITOS.EXCLUIDO) resumo.excluidos++;
    else resumo.revisar++;
    saida.push(entrada);
  }
  return { perfis: saida, resumo };
}

/** Ordem de trabalho: Incluído primeiro, depois Revisar, por fim Excluído. */
const SIMUL8_PESO_VEREDITO = { Incluído: 0, Revisar: 1, Excluído: 2 };

function simul8OrdenarPorVeredito(perfis) {
  return [...(perfis || [])].sort((a, b) => {
    const pa = SIMUL8_PESO_VEREDITO[a.filtro && a.filtro.resultado] ?? 3;
    const pb = SIMUL8_PESO_VEREDITO[b.filtro && b.filtro.resultado] ?? 3;
    if (pa !== pb) return pa - pb;
    return String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR");
  });
}

/** Modos de exportação previstos. */
const SIMUL8_MODOS_EXPORTACAO = {
  INCLUIDOS: "incluidos",
  INCLUIDOS_E_REVISAR: "incluidos-e-revisar",
  COMPLETA: "completa",
  EXCLUIDOS: "excluidos",
};

function simul8FiltrarParaExportacao(perfis, modo) {
  const lista = perfis || [];
  const r = SIMUL8_VEREDITOS;
  switch (modo) {
    case SIMUL8_MODOS_EXPORTACAO.INCLUIDOS:
      return lista.filter((p) => p.filtro && p.filtro.resultado === r.INCLUIDO);
    case SIMUL8_MODOS_EXPORTACAO.EXCLUIDOS:
      return lista.filter((p) => p.filtro && p.filtro.resultado === r.EXCLUIDO);
    case SIMUL8_MODOS_EXPORTACAO.COMPLETA:
      return lista;
    case SIMUL8_MODOS_EXPORTACAO.INCLUIDOS_E_REVISAR:
    default:
      return lista.filter(
        (p) => p.filtro && (p.filtro.resultado === r.INCLUIDO || p.filtro.resultado === r.REVISAR),
      );
  }
}

/**
 * Monta a expressão de busca combinada (um único pedido ao LinkedIn, com OU).
 * NUNCA usa E — o perfil entra quando o cargo tem QUALQUER uma das palavras.
 */
function simul8ExpressaoCombinada(keywords) {
  const limpas = (keywords || []).map((k) => String(k || "").trim()).filter(Boolean);
  return limpas.join(" OR ");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SIMUL8_TERMOS_PADRAO,
    SIMUL8_VEREDITOS,
    SIMUL8_MODOS_EXPORTACAO,
    simul8Normalizar,
    simul8AchatarTermos,
    simul8ContemTermo,
    simul8TermosEncontrados,
    simul8CargoIndeterminado,
    simul8ClassificarCargo,
    simul8ClassificarLote,
    simul8OrdenarPorVeredito,
    simul8FiltrarParaExportacao,
    simul8ExpressaoCombinada,
  };
}

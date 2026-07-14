// lib/classifier.js — filtro comercial oficial da EC Projetos para oferta do
// SIMUL8. Módulo puro (sem DOM/chrome), analisa Nome | Cargo/descrição |
// LinkedIn de um contato JÁ CONSOLIDADO (ver lib/consolidate.js) e devolve
// senioridade normalizada, área principal, pontuação (0-100), prioridade
// (A/B/C/D/Descartado), justificativa e gancho específico para SIMUL8.
//
// Nunca inventa informação ausente: toda inferência vem só do texto de cargo
// realmente coletado (cargoOriginal) + do sinal possivelVinculoMultiplo já
// calculado pela consolidação (Nível 3 de dedup) — nunca do nome ou de
// suposições externas.

// ---------------------------------------------------------------------------
// Utilidades de texto
// ---------------------------------------------------------------------------
function normalizarTexto(texto) {
  return (typeof texto === "string" ? texto : "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, ""); // remove acentos só para comparação de palavra-chave, nunca para exibição
}

function contemAlguma(textoNormalizado, palavras) {
  return palavras.some((p) => textoNormalizado.includes(normalizarTexto(p)));
}

// ---------------------------------------------------------------------------
// Seção 11 — senioridades aceitas (PT/EN/ES) e seus pesos (Seção 14)
// ---------------------------------------------------------------------------
const SENIORIDADE_BUCKETS = [
  {
    rotulo: "Gerente geral / Head",
    pontos: 20,
    termos: ["gerente geral", "general manager", "gerente general", "head", "gerencia general"],
  },
  {
    rotulo: "Gerente",
    pontos: 18,
    termos: ["gerente", "manager", "gerente tecnico", "gerente técnico", "technical manager"],
  },
  {
    rotulo: "Coordenador / Líder",
    pontos: 14,
    termos: [
      "coordenador",
      "coordenadora",
      "coordinator",
      "coordinador",
      "lider",
      "líder",
      "lider executivo",
      "líder executivo",
      "lider de area",
      "líder de área",
      "team lead",
      "lead",
      "leader",
      "coordenador operacional",
      "coordenador tecnico",
      "coordenador técnico",
    ],
  },
  {
    rotulo: "Engenheiro sênior / Especialista",
    pontos: 10,
    termos: [
      "engenheiro senior",
      "engenheiro sênior",
      "senior engineer",
      "ingeniero senior",
      "ingeniero sénior",
      "engenheiro master",
      "master engineer",
      "engenheiro especialista",
      "specialist engineer",
      "especialista senior operacional",
      "especialista sênior operacional",
      "consultor tecnico senior operacional",
      "consultor técnico sênior operacional",
    ],
  },
];

// ---------------------------------------------------------------------------
// Seção 12 — exclusões (PT/EN/ES). Termos "fortes" nunca são anulados por
// bater também em SENIORIDADE_BUCKETS — só entram aqui palavras que a Seção
// 11 explicitamente NÃO aceita (analista, assistente, estagiário, júnior,
// aposentado, fornecedor). "técnico"/"consultor" isolados também excluem,
// mas só se NENHUM termo de SENIORIDADE_BUCKETS bater antes (ver
// classificarSenioridade) — "coordenador técnico"/"consultor técnico sênior
// operacional" são aceitos pela Seção 11 e nunca chegam a esta checagem.
// ---------------------------------------------------------------------------
const EXCLUSAO_DURA_TERMOS = [
  "analista",
  "analyst",
  "assistente",
  "assistant",
  "asistente",
  "estagiario",
  "estagiário",
  "estagiaria",
  "intern",
  "trainee",
  "becario",
  "becaria",
  "pasante",
  "junior",
  "júnior",
  "jr.",
  "jr ",
  "aposentado",
  "retired",
  "retirado",
  "jubilado",
  "fornecedor",
  "supplier",
  "proveedor",
];
const TECNICO_OU_CONSULTOR_ISOLADO = [
  "tecnico",
  "técnico",
  "technician",
  "tecnico de campo",
  "consultor",
  "consultant",
  "consultora",
];

// ---------------------------------------------------------------------------
// Seção 12 — áreas administrativas (excluir salvo aderência operacional
// muito clara — só penaliza se NENHUM termo de área prioritária também bater).
// ---------------------------------------------------------------------------
const AREA_ADMINISTRATIVA_TERMOS = [
  "recursos humanos",
  "rh ",
  " rh",
  "human resources",
  "recrutamento",
  "recruiting",
  "recruitment",
  "juridico",
  "jurídico",
  "legal",
  "jurídica",
  "comunicacao",
  "comunicação",
  "communications",
  "comunicaciones",
  "marketing",
  "relacoes institucionais",
  "relações institucionais",
  "institutional relations",
  "relacoes governamentais",
  "relações governamentais",
  "government relations",
  "relacoes comunitarias",
  "relações comunitárias",
  "community relations",
  "saude ocupacional",
  "saúde ocupacional",
  "occupational health",
  "auditoria",
  "audit",
  "compliance",
  "diversidade",
  "diversity",
  "sustentabilidade",
  "sustainability",
  "meio ambiente",
  "environment",
  "environmental",
  "controladoria",
  "controllership",
  "controlling financeiro",
];

// ---------------------------------------------------------------------------
// Seção 13/14 — aderência funcional: pontos exatos por bucket (usa o MAIOR
// valor entre todos os buckets que baterem no texto — não soma, para não
// contar 2x o mesmo sinal em buckets que compartilham palavra-chave).
// ---------------------------------------------------------------------------
const ADERENCIA_FUNCIONAL_BUCKETS = [
  {
    pontos: 35,
    termos: [
      "simulacao",
      "simulação",
      "simulation",
      "simulador",
      "gemeo digital",
      "gêmeo digital",
      "digital twin",
    ],
  },
  {
    pontos: 30,
    termos: [
      "excelencia operacional",
      "excelência operacional",
      "operational excellence",
      "melhoria continua",
      "melhoria contínua",
      "continuous improvement",
      "mejora continua",
      "excelencia operativa",
      "performance",
    ],
  },
  {
    pontos: 30,
    termos: [
      "planejamento integrado",
      "integrated planning",
      "s&op",
      "sop integrado",
      "ibp",
      "coi",
      "torre de controle",
      "control tower",
    ],
  },
  { pontos: 30, termos: ["operacoes integradas", "operações integradas", "integrated operations"] },
  {
    pontos: 25,
    termos: [
      "operacoes",
      "operações",
      "producao",
      "produção",
      "mina",
      "usina",
      "ferrovia",
      "porto",
      "operations",
      "production",
      "mine",
      "mining",
      "plant",
      "railway",
      "port",
    ],
  },
  {
    pontos: 25,
    termos: [
      "manutencao",
      "manutenção",
      "maintenance",
      "pcm",
      "confiabilidade",
      "reliability",
      "gestao de ativos",
      "gestão de ativos",
      "asset management",
    ],
  },
  {
    pontos: 25,
    termos: [
      "planejamento operacional",
      "operational planning",
      "planificacion operativa",
      "planificación operativa",
    ],
  },
  {
    pontos: 25,
    termos: ["logistica", "logística", "logistics", "cadeia integrada", "supply chain integrada"],
  },
  {
    pontos: 20,
    termos: [
      "projetos de capital",
      "capex",
      "fel",
      "pmo",
      "implantacao",
      "implantação",
      "capital projects",
      "project controls",
    ],
  },
  {
    pontos: 20,
    termos: [
      "processos",
      "automacao",
      "automação",
      "tecnologia operacional",
      "inovacao",
      "inovação",
      "innovation",
      "automation",
      "operational technology",
    ],
  },
  { pontos: 10, termos: ["engenharia", "engineering", "ingenieria", "ingeniería"] },
];

// ---------------------------------------------------------------------------
// Áreas principais alinhadas aos rankings da Seção 17 — prioridade de
// checagem nesta ordem (1º match categórico vence; distinto da pontuação
// acima, que usa o maior valor entre TODOS os buckets).
// ---------------------------------------------------------------------------
const AREA_PRINCIPAL_BUCKETS = [
  { area: "Simulação", termos: ADERENCIA_FUNCIONAL_BUCKETS[0].termos },
  {
    area: "Logística, Ferrovia e Portos",
    termos: [
      "logistica",
      "logística",
      "logistics",
      "ferrovia",
      "porto",
      "railway",
      "port",
      "cadeia integrada",
    ],
  },
  {
    area: "Manutenção e Confiabilidade",
    termos: [
      "manutencao",
      "manutenção",
      "maintenance",
      "pcm",
      "confiabilidade",
      "reliability",
      "gestao de ativos",
      "gestão de ativos",
      "frota",
      "fleet",
    ],
  },
  {
    area: "Planejamento",
    termos: [
      "planejamento",
      "planning",
      "s&op",
      "ibp",
      "coi",
      "torre de controle",
      "control tower",
      "planificacion",
      "planificación",
    ],
  },
  {
    area: "Projetos, CAPEX e Implantação",
    termos: [
      "capex",
      "fel",
      "pmo",
      "implantacao",
      "implantação",
      "project controls",
      "prontidao operacional",
      "prontidão operacional",
      "ramp-up",
      "ramp up",
    ],
  },
  {
    area: "Excelência Operacional, Processos e Tecnologia",
    termos: [
      "excelencia operacional",
      "excelência operacional",
      "melhoria continua",
      "melhoria contínua",
      "performance",
      "processos",
      "automacao",
      "automação",
      "tecnologia operacional",
      "transformacao digital",
      "transformação digital",
      "inovacao",
      "inovação",
    ],
  },
  {
    area: "Operações",
    termos: [
      "operacoes",
      "operações",
      "producao",
      "produção",
      "mina",
      "usina",
      "beneficiamento",
      "operations",
      "production",
      "infraestrutura operacional",
    ],
  },
];

// ---------------------------------------------------------------------------
// Seção 15 — vocabulário de ganchos específicos por área (nunca frases
// genéricas como "pode se beneficiar do SIMUL8").
// ---------------------------------------------------------------------------
const GANCHO_POR_AREA = {
  Simulação:
    "Já atua com simulação — gancho direto: cenários e trade-offs para validação operacional antes de investir.",
  "Logística, Ferrovia e Portos":
    "Gancho: dimensionamento de frota, pátios ferroviários e operações portuárias — integração mina–ferrovia–porto.",
  "Manutenção e Confiabilidade":
    "Gancho: disponibilidade de ativos e planejamento de manutenção — análise de capacidade e gargalos.",
  Planejamento:
    "Gancho: planejamento de produção e cenários — trade-offs de capacidade antes de comprometer o plano.",
  "Projetos, CAPEX e Implantação":
    "Gancho: validação operacional de CAPEX e prontidão operacional para ramp-up.",
  "Excelência Operacional, Processos e Tecnologia":
    "Gancho: análise de gargalos e filas para priorizar iniciativas de melhoria contínua.",
  Operações: "Gancho: análise de capacidade e dimensionamento de recursos da operação.",
  "Genérica/Não identificada": null, // tratado explicitamente em construirGancho — nunca usa frase genérica de venda
};

function classificarSenioridade(textoNormalizado) {
  for (const bucket of SENIORIDADE_BUCKETS) {
    if (contemAlguma(textoNormalizado, bucket.termos)) {
      return { rotulo: bucket.rotulo, pontos: bucket.pontos, encontrada: true };
    }
  }
  return { rotulo: "Não identificada", pontos: 0, encontrada: false };
}

/**
 * Soma os buckets da Seção 14 que baterem no texto, mas cada TERMO só pode
 * "pagar" 1 bucket — o de maior valor entre os que ele aparece em (a lista já
 * está em ordem decrescente de pontos). Sem essa regra, uma única palavra
 * como "mina" (presente em 2 buckets de mesmo valor) contaria pontos em
 * dobro; com ela, sinais genuinamente distintos (ex.: cargo menciona
 * "simulação" E "planejamento integrado") somam de verdade — é o que torna a
 * faixa 75-100 (Prioridade A, Seção 14) alcançável para um perfil realmente
 * forte, sem inflar artificialmente um perfil com 1 sinal só repetido.
 */
function calcularAderenciaFuncional(textoNormalizado) {
  const termosReclamados = new Set();
  let total = 0;
  for (const bucket of ADERENCIA_FUNCIONAL_BUCKETS) {
    const termoNovo = bucket.termos.find(
      (t) =>
        !termosReclamados.has(normalizarTexto(t)) && textoNormalizado.includes(normalizarTexto(t)),
    );
    if (!termoNovo) continue;
    total += bucket.pontos;
    for (const t of bucket.termos) termosReclamados.add(normalizarTexto(t));
  }
  return total;
}

function resolverAreaPrincipal(textoNormalizado) {
  for (const bucket of AREA_PRINCIPAL_BUCKETS) {
    if (contemAlguma(textoNormalizado, bucket.termos)) return bucket.area;
  }
  return "Genérica/Não identificada";
}

function calcularPoderInfluencia(textoNormalizado) {
  const corporativoRegional = ["corporativo", "corporate", "regional", "corredor", "corridor"];
  const operacaoAtivoUnidade = [
    "operacao",
    "operação",
    "ativo",
    "asset",
    "unidade",
    "unit",
    "planta",
    "plant",
    "site",
  ];
  if (contemAlguma(textoNormalizado, corporativoRegional))
    return { pontos: 15, rotulo: "Corporativo/regional" };
  if (contemAlguma(textoNormalizado, operacaoAtivoUnidade))
    return { pontos: 10, rotulo: "Operação/ativo/unidade" };
  return { pontos: 5, rotulo: "Atuação técnica sem poder decisório claro" };
}

/** Cargo é "genérico": só o título de senioridade, sem NENHUMA outra palavra qualificando a função. */
function ehCargoGenerico(cargoOriginal, senioridade) {
  if (!senioridade.encontrada) return false;
  const palavras = normalizarTexto(cargoOriginal).split(/\s+/).filter(Boolean);
  return palavras.length <= 2; // ex.: "gerente", "gerente geral", "head" — nada além do título
}

/** Descrição contraditória: sinal de senioridade atual junto de marcador explícito de papel passado ("ex-", "former", "anteriormente"). */
function ehDescricaoContraditoria(textoNormalizado, senioridade) {
  if (!senioridade.encontrada) return false;
  return /\bex[- ]|\bformer\b|\bex-|\banteriormente\b/.test(textoNormalizado);
}

function construirJustificativa({
  senioridade,
  areaPrincipal,
  aderencia,
  influencia,
  penalidades,
  vinculoMultiplo,
}) {
  const partes = [];
  partes.push(
    senioridade.encontrada
      ? `Senioridade: ${senioridade.rotulo} (+${senioridade.pontos}).`
      : "Senioridade não identificada no cargo (0 pontos).",
  );
  partes.push(
    aderencia > 0
      ? `Aderência funcional: ${areaPrincipal} (+${aderencia}).`
      : "Nenhuma aderência funcional identificada no cargo.",
  );
  partes.push(`Poder de influência: ${influencia.rotulo} (+${influencia.pontos}).`);
  if (penalidades.length > 0) {
    partes.push(`Penalidades: ${penalidades.map((p) => `${p.motivo} (${p.pontos})`).join("; ")}.`);
  }
  if (vinculoMultiplo)
    partes.push(
      "Possível vínculo com mais de uma empresa — revisar manualmente antes de qualquer contato.",
    );
  return partes.join(" ");
}

function construirGancho(areaPrincipal, aderencia) {
  if (aderencia <= 0 || areaPrincipal === "Genérica/Não identificada") {
    return "Aderência funcional não identificada pelo cargo informado — avaliar contexto adicional antes de abordar.";
  }
  return (
    GANCHO_POR_AREA[areaPrincipal] ||
    "Aderência funcional identificada, mas sem gancho específico mapeado para esta área — revisar manualmente."
  );
}

function resolverPrioridade(pontuacao) {
  if (pontuacao >= 75) return "Prioridade A";
  if (pontuacao >= 55) return "Prioridade B";
  if (pontuacao >= 35) return "Prioridade C";
  if (pontuacao >= 20) return "Prioridade D";
  return "Descartado";
}

/**
 * Classifica 1 contato já consolidado. Recebe { nome, cargoOriginal,
 * linkedin, possivelVinculoMultiplo } (demais campos do contato consolidado
 * são ignorados aqui) e devolve os campos de classificação da Seção 15 (sem
 * os campos que só a consolidação sabe preencher, como
 * palavrasChaveEncontradas/empresaSlug/empresaNome — o chamador faz o merge).
 */
export function classificarContatoSimul8(contato) {
  const cargoOriginal = (contato && contato.cargoOriginal) || "";
  const linkedin = (contato && contato.linkedin) || null;
  const vinculoMultiplo = !!(contato && contato.possivelVinculoMultiplo);

  // Registro inválido — sem cargo nenhum coletado, não há texto para analisar
  // e inventar qualquer classificação violaria a regra de não inventar dado ausente.
  if (!cargoOriginal || cargoOriginal === "—" || !linkedin) {
    return {
      senioridadeNormalizada: "Não identificada",
      areaPrincipal: "Genérica/Não identificada",
      pontuacao: 0,
      prioridade: "Descartado",
      justificativa:
        "Registro inválido — cargo não identificado na extração; não é possível classificar sem inventar informação.",
      ganchoSimul8: null,
    };
  }

  const textoNormalizado = normalizarTexto(cargoOriginal);

  // Exclusões duras (Seção 12) — nunca passam pela pontuação normal.
  const senioridadePreliminar = classificarSenioridade(textoNormalizado);
  if (!senioridadePreliminar.encontrada) {
    if (contemAlguma(textoNormalizado, EXCLUSAO_DURA_TERMOS)) {
      return {
        senioridadeNormalizada: "Excluído (Seção 12)",
        areaPrincipal: resolverAreaPrincipal(textoNormalizado),
        pontuacao: 0,
        prioridade: "Descartado",
        justificativa: `Cargo corresponde a um perfil explicitamente excluído pela régua comercial (analista/assistente/estagiário/júnior/aposentado/fornecedor): "${cargoOriginal}".`,
        ganchoSimul8: null,
      };
    }
    if (contemAlguma(textoNormalizado, TECNICO_OU_CONSULTOR_ISOLADO)) {
      return {
        senioridadeNormalizada: "Excluído (Seção 12)",
        areaPrincipal: resolverAreaPrincipal(textoNormalizado),
        pontuacao: 0,
        prioridade: "Descartado",
        justificativa: `Cargo indica "técnico"/"consultor" sem nenhum termo de senioridade aceito pela régua (Seção 11): "${cargoOriginal}".`,
        ganchoSimul8: null,
      };
    }
  }

  const senioridade = senioridadePreliminar;
  const areaPrincipal = resolverAreaPrincipal(textoNormalizado);
  const aderencia = calcularAderenciaFuncional(textoNormalizado);
  const influencia = calcularPoderInfluencia(textoNormalizado);

  const penalidades = [];
  if (ehCargoGenerico(cargoOriginal, senioridade))
    penalidades.push({ motivo: "cargo genérico", pontos: -20 });
  if (vinculoMultiplo) penalidades.push({ motivo: "vínculo com outra empresa", pontos: -50 });
  const admOperacionalClara = aderencia > 0; // "salvo aderência operacional muito clara" (Seção 12)
  if (contemAlguma(textoNormalizado, AREA_ADMINISTRATIVA_TERMOS) && !admOperacionalClara) {
    penalidades.push({ motivo: "área administrativa", pontos: -30 });
  }
  if (ehDescricaoContraditoria(textoNormalizado, senioridade))
    penalidades.push({ motivo: "descrição contraditória", pontos: -15 });
  if (aderencia === 0) penalidades.push({ motivo: "ausência de ligação operacional", pontos: -25 });

  const somaPenalidades = penalidades.reduce((acc, p) => acc + p.pontos, 0);
  const bruta = senioridade.pontos + aderencia + influencia.pontos + somaPenalidades;
  const pontuacao = Math.max(0, Math.min(100, bruta));
  const prioridade = resolverPrioridade(pontuacao);

  return {
    senioridadeNormalizada: senioridade.rotulo,
    areaPrincipal,
    pontuacao,
    prioridade,
    justificativa: construirJustificativa({
      senioridade,
      areaPrincipal,
      aderencia,
      influencia,
      penalidades,
      vinculoMultiplo,
    }),
    ganchoSimul8: prioridade === "Descartado" ? null : construirGancho(areaPrincipal, aderencia),
  };
}

/**
 * Classifica toda a base consolidada (Seção 10 — sem amostragem) e devolve a
 * lista de contatos com os campos da Seção 15 já mesclados, mais as
 * contagens por prioridade (Seção 16 usa isso direto no resumo).
 */
export function classificarBaseConsolidada(contatosConsolidados) {
  const lista = Array.isArray(contatosConsolidados) ? contatosConsolidados : [];
  const classificados = lista.map((c) => ({
    ...c,
    ...classificarContatoSimul8(c),
    selecionado: false,
  }));

  const contagem = {
    "Prioridade A": 0,
    "Prioridade B": 0,
    "Prioridade C": 0,
    "Prioridade D": 0,
    Descartado: 0,
  };
  for (const c of classificados) contagem[c.prioridade] = (contagem[c.prioridade] || 0) + 1;

  return { classificados, contagem, totalClassificados: classificados.length };
}

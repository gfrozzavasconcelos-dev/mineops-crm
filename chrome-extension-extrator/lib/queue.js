// lib/queue.js — fila sequencial empresa × palavra-chave (Seção 8), com
// pausa/retomada/cancelamento/pular, e helpers de persistência local com TTL
// (Seção 8: "Existe uma execução interrompida. Deseja continuar?"). Módulo
// puro (sem DOM/chrome) — background.js decide QUANDO chamar
// chrome.storage.local.set/get; este módulo só decide O QUE persistir e como
// interpretar o que foi lido de volta.

export const TTL_FILA_MS = 24 * 60 * 60 * 1000; // 24h — fila mais antiga que isso nunca é oferecida para retomada.
export const CHAVE_STORAGE_FILA = "extrator_fila_execucao";

/** Cria o estado inicial da fila a partir das empresas e palavras-chave já validadas/normalizadas. */
export function criarFila({ modo, empresas, palavrasChave, agoraISO }) {
  return {
    modo: modo === "empresa_atual" ? "empresa_atual" : "lista",
    empresas: (empresas || []).map((e) => ({ ...e, status: "pendente" })),
    palavrasChave: palavrasChave || [],
    indiceEmpresaAtual: 0,
    indicePalavraChaveAtual: 0,
    status: "executando",
    resultadosBrutos: [],
    avisos: [],
    erros: [],
    iniciadoEm: agoraISO,
    atualizadoEm: agoraISO,
  };
}

/** Empresa e palavra-chave que devem ser processadas agora, ou null se a fila já terminou. */
export function proximoPasso(estado) {
  if (!estado || estado.status === "concluido" || estado.status === "cancelado") return null;
  const empresa = estado.empresas[estado.indiceEmpresaAtual];
  const palavraChave = estado.palavrasChave[estado.indicePalavraChaveAtual];
  if (!empresa || palavraChave === undefined) return null;
  return { empresa, palavraChave, ordemPalavraChave: estado.indicePalavraChaveAtual };
}

function clonar(estado) {
  return JSON.parse(JSON.stringify(estado));
}

function avancarPonteiro(novo) {
  novo.indicePalavraChaveAtual += 1;
  if (novo.indicePalavraChaveAtual >= novo.palavrasChave.length) {
    novo.empresas[novo.indiceEmpresaAtual].status = "concluida";
    novo.indicePalavraChaveAtual = 0;
    novo.indiceEmpresaAtual += 1;
  }
  if (novo.indiceEmpresaAtual >= novo.empresas.length) {
    novo.status = "concluido";
  }
}

/**
 * Registra o resultado (bruto, ainda não consolidado) de 1 busca
 * empresa×palavra-chave e avança a fila para o próximo passo. `avisoLimite`
 * (booleano) marca se a extração bateu no limite configurado de tentativas
 * (Seção 7) — gera o aviso textual exato pedido.
 */
export function registrarResultado(estado, { itensBrutos, avisoLimite, agoraISO }) {
  const novo = clonar(estado);
  novo.resultadosBrutos.push(...(itensBrutos || []));
  if (avisoLimite) {
    novo.avisos.push({
      mensagem: "A extração atingiu o limite configurado. Os resultados podem estar incompletos.",
      empresaSlug: novo.empresas[novo.indiceEmpresaAtual]?.slug || null,
      palavraChave: novo.palavrasChave[novo.indicePalavraChaveAtual] ?? null,
      em: agoraISO,
    });
  }
  avancarPonteiro(novo);
  novo.atualizadoEm = agoraISO;
  return novo;
}

/** Registra um erro na busca atual sem descartar o progresso já feito — segue para o próximo passo. */
export function registrarErro(estado, { mensagem, agoraISO }) {
  const novo = clonar(estado);
  novo.erros.push({
    mensagem: mensagem || "Erro desconhecido.",
    empresaSlug: novo.empresas[novo.indiceEmpresaAtual]?.slug || null,
    palavraChave: novo.palavrasChave[novo.indicePalavraChaveAtual] ?? null,
    em: agoraISO,
  });
  avancarPonteiro(novo);
  novo.atualizadoEm = agoraISO;
  return novo;
}

export function pausar(estado, agoraISO) {
  if (estado.status !== "executando") return estado;
  return { ...clonar(estado), status: "pausado", atualizadoEm: agoraISO };
}

export function retomar(estado, agoraISO) {
  if (estado.status !== "pausado") return estado;
  return { ...clonar(estado), status: "executando", atualizadoEm: agoraISO };
}

export function cancelar(estado, agoraISO) {
  return { ...clonar(estado), status: "cancelado", atualizadoEm: agoraISO };
}

/** Pula a palavra-chave atual sem extrair nada dela — mesmo avanço de ponteiro do registrarResultado, sem itens. */
export function pularPalavraChave(estado, agoraISO) {
  const novo = clonar(estado);
  novo.avisos.push({
    mensagem: `Palavra-chave "${novo.palavrasChave[novo.indicePalavraChaveAtual]}" pulada manualmente.`,
    empresaSlug: novo.empresas[novo.indiceEmpresaAtual]?.slug || null,
    em: agoraISO,
  });
  avancarPonteiro(novo);
  novo.atualizadoEm = agoraISO;
  return novo;
}

/** Pula a empresa atual inteira (todas as palavras-chave restantes dela). */
export function pularEmpresa(estado, agoraISO) {
  const novo = clonar(estado);
  const empresa = novo.empresas[novo.indiceEmpresaAtual];
  if (empresa) {
    empresa.status = "pulada";
    novo.avisos.push({
      mensagem: `Empresa "${empresa.slug}" pulada manualmente.`,
      empresaSlug: empresa.slug,
      em: agoraISO,
    });
  }
  novo.indicePalavraChaveAtual = 0;
  novo.indiceEmpresaAtual += 1;
  if (novo.indiceEmpresaAtual >= novo.empresas.length) novo.status = "concluido";
  novo.atualizadoEm = agoraISO;
  return novo;
}

/** Volta o ponteiro para reexecutar a MESMA empresa×palavra-chave que acabou de dar erro (Seção 8: "repetir pesquisa com erro"). */
export function repetirPesquisaComErro(estado, agoraISO) {
  const novo = clonar(estado);
  if (novo.erros.length > 0) novo.erros.pop(); // a tentativa de repetir "perdoa" o último erro registrado
  novo.status = "executando";
  novo.atualizadoEm = agoraISO;
  return novo;
}

/** Resumo de progresso para exibição (Seção 8). */
export function progressoDaFila(estado) {
  if (!estado) return null;
  const totalEmpresas = estado.empresas.length;
  const totalPalavrasChave = estado.palavrasChave.length;
  const empresaAtual = estado.empresas[estado.indiceEmpresaAtual] || null;
  const unicosNoTotalPorLink = new Set(estado.resultadosBrutos.map((r) => r.linkedin)).size;
  const unicosNestaEmpresa = new Set(
    estado.resultadosBrutos
      .filter((r) => r.empresaSlug === empresaAtual?.slug)
      .map((r) => r.linkedin),
  ).size;
  return {
    status: estado.status,
    empresaAtualIndex: estado.indiceEmpresaAtual + 1,
    totalEmpresas,
    empresaAtualSlug: empresaAtual?.slug || null,
    palavraChaveAtualIndex: estado.indicePalavraChaveAtual + 1,
    totalPalavrasChave,
    palavraChaveAtual: estado.palavrasChave[estado.indicePalavraChaveAtual] ?? null,
    extraidosNestaPesquisa: estado.resultadosBrutos.length,
    unicosNestaEmpresa,
    unicosNoTotal: unicosNoTotalPorLink,
    avisos: estado.avisos.length,
    erros: estado.erros.length,
  };
}

/**
 * Decide se uma fila salva deve ser oferecida para retomada (Seção 8): não
 * está concluída/cancelada, e não passou do TTL.
 */
export function deveOferecerRetomada(estadoSalvo, agoraMs, ttlMs = TTL_FILA_MS) {
  if (!estadoSalvo || !estadoSalvo.atualizadoEm) return false;
  if (estadoSalvo.status === "concluido" || estadoSalvo.status === "cancelado") return false;
  const idadeMs = agoraMs - new Date(estadoSalvo.atualizadoEm).getTime();
  return idadeMs >= 0 && idadeMs <= ttlMs;
}

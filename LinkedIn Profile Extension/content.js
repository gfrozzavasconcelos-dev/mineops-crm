// ---------------------------------------------------------------------------
// Content script — roda em páginas do LinkedIn. Nunca fala com o Supabase
// diretamente: só extrai dados da página atual e troca mensagens com
// background.js. Depende de linkedin-utils.js (carregado antes, no manifest).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Diagnóstico (restauração do launcher/painel — "extensão não aparece em
// nenhum perfil do LinkedIn") — desligar (DIAGNOSTICO = false) antes de
// distribuir/publicar a extensão. Fica ligado em desenvolvimento de
// propósito: esta extensão não passa por nenhum passo de build/bundling (é
// carregada como está, via "Carregar sem compactação"), então não há como
// injetar uma flag de ambiente diferente entre dev e produção — este é o
// único interruptor.
//
// Categorias (mesmo prefixo [EC-CRM-EXT] usado pelo service worker,
// background.js, para filtrar os dois consoles — página + service worker —
// pela mesma string ao investigar um problema):
//  - BOOT: carregamento/inicialização do content script e navegação SPA.
//  - LAUNCHER: criação/montagem do botão flutuante "CRM" no documento.
//  - PANEL: abertura/fechamento/render do painel e seu estado persistido.
//  - BACKGROUND: mensagens indo/vindo do service worker.
//  - EXTRACTION: extração de nome/cargo/empresa do cabeçalho do perfil —
//    registra campo encontrado ou não, estratégia/seletor usado e o motivo de
//    rejeitar cada candidato a empresa. Nunca registra token ou credencial.
// ---------------------------------------------------------------------------
// Desligado por padrão (era `true`, o que despejava ~33 console.log em TODA
// página do linkedin.com, inclusive feed/jobs/messaging). Para depurar, trocar
// para `true` localmente e recarregar a extensão.
// Isto deveria ser flag de BUILD (dev vs prod), não constante editada à mão —
// enquanto a extensão é script clássico sem bundler não há como injetar
// ambiente. Resolver junto com o passo de build (ver docs/claude/extensao-linkedin.md).
const DIAGNOSTICO = false;
function logDiag(categoria, ...args) {
  if (DIAGNOSTICO) console.log(`[EC-CRM-EXT][${categoria}]`, ...args);
}
logDiag("BOOT", "content script carregado", {
  url: location.href,
  readyState: document.readyState,
});

const FEEDBACK = {
  consultando: "Verificando cadastro...",
  encontrado: "Contato já cadastrado no CRM.",
  encontradoPorNomeEmpresa: "Contato localizado por nome e empresa.",
  possivelMatch: "Possível contato já cadastrado no CRM.",
  naoEncontrado: "Contato não encontrado no CRM.",
  cadastrando: "Cadastrando contato...",
  cadastradoSucesso: "Contato cadastrado com sucesso.",
  jaCadastrado: "Contato já cadastrado no CRM.",
  atualizando: "Atualizando...",
  statusConfirmado: "Status atualizado e confirmado no CRM.",
  prioridadeConfirmada: "Prioridade atualizada e confirmada no CRM.",
  followupConfirmado: "Follow-up reagendado e confirmado no CRM.",
  verificacaoAceiteConfirmada: "Verificação registrada — follow-up reagendado e confirmado no CRM.",
  verificacaoAceiteSemAceite:
    'Última verificação registrada — contato movido para "Verificações sem aceite" no CRM.',
  campoConfirmado: "Contato atualizado e confirmado no CRM.",
  observacoesSalvas: "Observações salvas e confirmadas no CRM.",
  // 403 do Supabase. Desde que a RLS passou a exigir autenticação
  // (20260724100000_rls_exige_autenticacao.sql, CONFIRMADA aplicada em
  // produção em 2026-08-03), a causa de longe mais comum não é "a chave está
  // errada" nem "a policy está errada" — é sessão ausente/expirada/de uma
  // conta que não é do CRM. A mensagem antiga ("Verifique RLS/chave") mandava
  // o usuário mexer justamente no que quase nunca é o problema.
  erroPermissao:
    "Acesso negado pelo Supabase (RLS). Faça login na extensão com a mesma conta do CRM — se já estiver logado, saia e entre de novo.",
  // Config ausente é um problema DIFERENTE de acesso negado: antes as duas
  // situações caíam na mesma frase sobre RLS, o que escondia o caso trivial
  // de "a extensão nunca foi configurada".
  naoConfigurado:
    "Extensão sem URL/chave do Supabase configuradas. Abra as configurações e use 'Restaurar padrão'.",
  // Instrução de "clique com o botão direito no ícone > Opções" removida: o
  // botão do painel agora abre as Opções de verdade (antes chamava
  // chrome.runtime.openOptionsPage() no content script, onde essa função não
  // existe — o clique não fazia nada e a instrução manual era a única saída).
  naoAutenticado: "Faça login na extensão para continuar — use o botão abaixo.",
  falhaConexao: "Falha de conexão. Tente novamente.",
  erroConsulta: "Erro ao consultar o CRM",
  sincronizando: "Sincronizando LinkedIn...",
  linkedinSincronizado: "LinkedIn sincronizado no CRM.",
  linkedinConflito:
    "Este contato já tem um LinkedIn diferente cadastrado — verifique manualmente no CRM.",
  verificacaoDesatualizada: "Verificação desatualizada — atualizando...",
};

// Rótulo humano do critério de correspondência (Seção 5/8 do pedido) — usado
// só para exibição, nunca para decidir nada (a decisão já veio pronta do
// background em resp.status).
const ROTULO_CRITERIO = {
  exact_linkedin: "LinkedIn exato",
  linkedin_original_match: "LinkedIn original (ainda não indexado)",
  linkedin_and_name: "LinkedIn + nome",
  exact_name_and_company: "Nome + empresa",
  possible_match: "Possível correspondência por nome",
};

const CODES_PERMISSAO = new Set([
  "SUPABASE_UNAUTHORIZED",
  "SUPABASE_FORBIDDEN_RLS",
  "SUPABASE_KEY_MISSING",
  "SUPABASE_NOT_CONFIGURED",
]);
const CODES_CONEXAO = new Set(["NETWORK_ERROR", "TIMEOUT"]);
// Subconjunto de CODES_PERMISSAO que significa especificamente "Supabase/CRM
// não configurado" (URL/chave ausentes) — diferente de RLS/401 (configurado,
// mas acesso negado). Usado só pelo diagnóstico visível no painel (Seção 7).
const CODES_NAO_CONFIGURADO = new Set(["SUPABASE_NOT_CONFIGURED", "SUPABASE_KEY_MISSING"]);

// Valor especial do seletor de empresa que representa "criar uma nova empresa
// com o nome detectado" — nunca colide com um UUID real.
const OPCAO_NOVA_EMPRESA = "__nova_empresa__";

const state = {
  panelOpen: false,
  minimizado: false,
  busy: false,
  phase: "idle", // idle | loading | not_found | found | found_by_name_company | possible_match | ambiguous | error
  message: "",
  errorDetail: null,
  // Código do último erro (ex.: AUTH_REQUIRED) — o painel usa para decidir a
  // AÇÃO em destaque: erro de sessão/permissão vira um botão primário "Fazer
  // login", em vez de deixar o caminho do login escondido num botão
  // secundário genérico ao lado de "Tentar novamente".
  errorCode: null,
  // Preenchido só se a própria abertura das Opções falhar — sem isto, um clique
  // que não funciona não deixa rastro nenhum na interface.
  erroAberturaConfiguracoes: null,
  extracted: null,
  contact: null,
  currentUrl: null,
  empresas: [],
  empresasCarregadas: false,
  empresaEscolha: "", // "" = nenhuma | OPCAO_NOVA_EMPRESA | <uuid>
  prioridadeEscolha: "Média",
  // Responsáveis reais do CRM (Seção 4/5 do pedido) — mesmo padrão de cache de
  // empresas: busca uma vez por carregamento do content script, invalidado só
  // se precisar (não há criação de responsável pela extensão, então nunca
  // precisa invalidar depois de carregado).
  responsaveis: [],
  responsaveisCarregadas: false,
  // Área/responsável/follow-up do formulário de CADASTRO (contato novo) — "" =
  // nenhum valor escolhido ainda. Para contato EXISTENTE, esses 3 campos são
  // editados direto em state.contact (mesmo padrão de prioridade/status:
  // salva imediato no change, sem draft separado).
  areaEscolha: "",
  responsavelEscolha: "",
  followupEscolha: "",
  crmAppUrl: "",
  // Observações — contato existente: draft local (null = sem edição, usa
  // contact.observacoes) e estado de exibição (nunca sobrescrito
  // automaticamente por outra ação, para nunca perder texto sendo digitado).
  observacoesEditadas: null,
  observacoesEstado: "salvo", // salvo | alterado | salvando | erro
  observacoesErro: null, // mensagem inline, não troca de fase (preserva o textarea)
  // Detecção automática de relacionamento (convite/aceite) — nunca persistida
  // além do próprio ciclo de vida do content script (reset em toda troca de
  // perfil, ver resetarEstadoParaNovoPerfil). `mensagem` é o feedback curto
  // exibido no painel ("Conectado detectado — CRM sincronizado" etc.), nunca
  // um estado que bloqueia o resto do painel.
  relacionamento: { fase: "ocioso", mensagem: null },
  // Observações — formulário de cadastro (contato inexistente).
  observacoesNovoContato: "",
  // 2+ candidatos que a busca não conseguiu desambiguar sozinha (colisão real
  // de linkedin_normalizado, colisão do campo linkedin original ou 2+
  // contatos com o mesmo nome+empresa/nome) — fase "ambiguous". Nenhuma
  // edição é permitida nesse estado, nunca escolhe um dos candidatos sozinho.
  ambiguousContacts: [],
  // JORNADA COMERCIAL do contato encontrado — carregada sob demanda, depois da
  // identificação (nunca junto: a identificação precisa responder rápido).
  // `null` = ainda não pedida; `{carregando:true}` = em voo. Nunca é inventada
  // a partir do status quando a leitura falha — ver renderJornada.
  jornada: null,
  jornadaErro: null,
  // Critério (resp.status/resp.criterio), confiança e horário da última
  // verificação — Seção 5/8 do pedido: sempre exibidos junto do contato
  // encontrado, nunca só implícitos no texto da mensagem.
  criterio: null,
  confianca: null,
  conflitos: [],
  verificadoEm: null,
  // Ação explícita "Sincronizar LinkedIn" (Seção 9) — pede confirmação antes
  // de gravar; nunca acontece sozinho. sincronizarErro só é populado com
  // LINKEDIN_CONFLICT (LinkedIn diferente já cadastrado) — nunca sobrescreve
  // automaticamente, mostra o conflito e para.
  sincronizarPendente: false,
  sincronizarErro: null,
  // true durante uma reverificação automática disparada por retomar o foco da
  // aba com a última verificação desatualizada — mantém o conteúdo já
  // exibido na tela (nunca troca para "loading" cheio), só acrescenta um
  // aviso "Verificação desatualizada", removido assim que a resposta fresca
  // chegar (Seção 7/11 do pedido).
  verificacaoDesatualizada: false,
  // Timestamp (ms, Date.now()) da última tentativa de consulta CONCLUÍDA
  // (sucesso ou erro) — usado só para decidir se, ao retomar o foco da aba, a
  // verificação já está velha o bastante para justificar uma nova (Seção 7).
  ultimaConsultaEm: null,
  // true assim que o usuário edita manualmente Nome/Cargo no cadastro — a
  // partir daí a extração em segundo plano (tentarCompletarExtracao) nunca
  // mais sobrescreve o campo, mesmo que ache um valor "melhor" depois.
  extractionEditadoManualmente: false,
  // Diagnóstico (Seção 10): null = ainda não tentou nenhuma mensagem;
  // true/false = resultado da ÚLTIMA tentativa de falar com background.js
  // (chrome.runtime.lastError) — nunca confunde "background inacessível" com
  // "Supabase/CRM retornou erro" (esse segundo caso já é tratado por resp.ok).
  backgroundAcessivel: null,
  // null = ainda não sabe; false só quando um erro SUPABASE_NOT_CONFIGURED/
  // SUPABASE_KEY_MISSING já apareceu; true assim que qualquer resposta ok:true
  // chegar (prova que URL+chave estão configuradas e funcionando).
  crmConfigurado: null,
  // Gate de motivo estruturado antes de "Perdido" (contato existente) — mesmo
  // padrão do MotivoPerdaDialog do CRM: null = nenhuma troca para Perdido em
  // andamento (botões de status normais); objeto = escolhendo motivos (1+
  // obrigatório) + observação opcional antes de confirmar. Nunca salva nada
  // enquanto este objeto existir — só ao clicar "Confirmar perda".
  perdaPendente: null,
  // Idioma escolhido manualmente no seletor do botão "Copiar convite" — null
  // = detecção automática (detectarIdiomaContatoExt). Reset a cada troca de
  // perfil (resetarEstadoParaNovoPerfil) — mesmo padrão do seletor de idioma
  // da ficha do contato no CRM web (idiomaEscolha, contatos/$id.tsx).
  idiomaConviteEscolha: null,
  // Mesmo padrão de idiomaConviteEscolha, mas independente — o usuário pode
  // corrigir o idioma de UM botão sem afetar o outro (ex.: perfil ambíguo em
  // que só a mensagem de abordagem precisa de ajuste). Ambos partem do MESMO
  // idioma detectado automaticamente (2026-08-20).
  idiomaAbordagemEscolha: null,
  idiomaConviteReuniaoEscolha: null,
  // Editor "Mensagens" (Seção 4 do pedido) — personalização dos 3 templates
  // direto no painel. NUNCA por perfil (ao contrário de idiomaXEscolha
  // acima): sobrevive à troca de perfil (resetarEstadoParaNovoPerfil não
  // toca aqui), porque o texto do template é global à conta, não ao contato
  // observado. `overrides`: mapa "tipo:idioma" -> texto salvo no Supabase
  // (modelos_mensagem) — ausente = usa o padrão oficial (MSG_TEMPLATE_*).
  // `carregado`: overrides já foram buscados nesta sessão do content script
  // (busca 1x, reaproveita depois — mesmo padrão de empresas/responsáveis).
  modelosMensagem: {
    aberto: false,
    carregado: false,
    overrides: {},
    tipoSelecionado: "conexao_padrao",
    idiomaSelecionado: "Português",
    rascunho: "",
    rascunhoSujo: false,
    salvando: false,
    erro: null,
  },
};

let widgetRoot = null;

// Incrementado a cada troca de perfil (resetarEstadoParaNovoPerfil). As ações
// assíncronas abaixo capturam o valor vigente antes do await e o comparam
// depois: se mudou, o usuário trocou de perfil enquanto a resposta estava a
// caminho, e ela é descartada — nunca aplicada ao perfil errado.
let requestGeneration = 0;

// MutationObserver ativo da detecção de relacionamento (convite/aceite) —
// no máximo um por vez; sempre desconectado antes de criar outro (troca de
// perfil, ou status deixou de pertencer ao universo elegível). Nunca em
// `state` — são handles de runtime, não dado exibível.
//
// `relacionamentoGeracaoAtiva` guarda a geração (ver requestGeneration) cujo
// ciclo de observação está rodando agora — idempotência sem depender da FASE
// da detecção (achado real desta auditoria, ver nota grande abaixo de
// `iniciarObservacaoRelacionamento`: a fase "confirmado"/"sincronizado" NÃO
// significa mais "pode desligar o observer", então não serve mais de guarda
// de reentrância).
let observadorRelacionamento = null;
let timeoutRelacionamento = null;
let pollFallbackRelacionamento = null;
let relacionamentoGeracaoAtiva = null;

// ---------------------------------------------------------------------------
// Mensageria com o background
// ---------------------------------------------------------------------------
// Causa raiz real (achado desta auditoria, motivada por relatos de "não
// detecta de primeira" e "falha mesmo recadastrando"): o service worker do
// MV3 é suspenso pelo Chrome após ociosidade e precisa "acordar" antes de
// registrar o listener de `chrome.runtime.onMessage` — uma mensagem enviada
// bem no instante da injeção do content script (troca de perfil recém-feita,
// ou clique logo após o Chrome já ter suspendido o worker) pode chegar ANTES
// desse registro, e o Chrome reporta isso como `chrome.runtime.lastError`
// ("Could not establish connection. Receiving end does not exist.") — nunca
// um erro de negócio/permissão do CRM. Sem retry, `enviarMensagem` resolvia
// direto para `NETWORK_ERROR` e quem chamou desistia (fase "error"/"loading"
// parado) — indistinguível de uma falha de rede real. O clique manual
// "funcionava" só porque, alguns segundos depois, o worker já tinha acordado
// por outra mensagem qualquer. Nunca reciente para erro de negócio (esses já
// chegam como `resposta.ok === false` com outro `code`, sem passar por
// `chrome.runtime.lastError` — ver `mensagemDeErro`).
// "extension context invalidated" fica de fora de propósito: significa que a
// extensão foi recarregada/atualizada e este content script está órfão —
// permanente até a página recarregar, nunca resolve com retry (retentar só
// adicionaria ~1.7s de espera para o mesmo erro final).
const REGEX_ERRO_TRANSIENTE_BACKGROUND =
  /(receiving end does not exist|could not establish connection|message port closed)/i;
const ENVIAR_MENSAGEM_ESPERA_MS = [200, 500, 1000];

function aguardarMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enviarMensagemUmaVez(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resposta) => {
        if (chrome.runtime.lastError) {
          state.backgroundAcessivel = false;
          logDiag(
            "BACKGROUND",
            "sendMessage lastError",
            msg.type,
            chrome.runtime.lastError.message,
          );
          resolve({ ok: false, code: "NETWORK_ERROR", message: chrome.runtime.lastError.message });
          return;
        }
        state.backgroundAcessivel = true;
        // Uma resposta ok:true só é possível se o Supabase estiver configurado
        // e respondendo — prova positiva, sem precisar de uma mensagem dedicada.
        if (resposta && resposta.ok) state.crmConfigurado = true;
        resolve(
          resposta || { ok: false, code: "NETWORK_ERROR", message: "Sem resposta do background." },
        );
      });
    } catch (err) {
      state.backgroundAcessivel = false;
      logDiag("BACKGROUND", "enviarMensagem lançou antes de chamar sendMessage", msg.type, err);
      resolve({
        ok: false,
        code: "NETWORK_ERROR",
        message: String(err && err.message ? err.message : err),
      });
    }
  });
}

/** Retenta só o erro transiente de service worker dormindo (ver comentário
 * acima) — nunca um erro de negócio/permissão, que já vem com outro `code` e
 * é resolvido sem passar por `chrome.runtime.lastError`. Teto de tentativas
 * curto (3, ~1.7s no total) — nunca mascara uma falha real/persistente. */
async function enviarMensagem(msg) {
  for (let tentativa = 0; ; tentativa++) {
    const resposta = await enviarMensagemUmaVez(msg);
    const transiente =
      !resposta.ok &&
      resposta.code === "NETWORK_ERROR" &&
      REGEX_ERRO_TRANSIENTE_BACKGROUND.test(String(resposta.message || ""));
    if (!transiente || tentativa >= ENVIAR_MENSAGEM_ESPERA_MS.length) return resposta;
    logDiag(
      "BACKGROUND",
      `service worker parece dormindo — retentando (${tentativa + 1}/${ENVIAR_MENSAGEM_ESPERA_MS.length})`,
      msg.type,
    );
    await aguardarMs(ENVIAR_MENSAGEM_ESPERA_MS[tentativa]);
  }
}

function mensagemDeErro(resp) {
  if (!resp) return FEEDBACK.falhaConexao;
  // Checado ANTES de CODES_PERMISSAO: "sem sessão"/"sessão expirada" precisa
  // de uma ação diferente ("faça login") de "RLS negou"/"chave ausente"
  // (ambos genéricos em erroPermissao) — mensagem certa evita o usuário
  // tentar mexer em URL/chave quando na verdade só precisa logar de novo.
  if (resp.code === "AUTH_REQUIRED") return FEEDBACK.naoAutenticado;
  // Config ausente antes de "acesso negado": as duas coisas estão em
  // CODES_PERMISSAO, mas exigem ações opostas (configurar vs. logar).
  if (CODES_NAO_CONFIGURADO.has(resp.code)) return FEEDBACK.naoConfigurado;
  if (CODES_PERMISSAO.has(resp.code)) return FEEDBACK.erroPermissao;
  if (CODES_CONEXAO.has(resp.code)) return FEEDBACK.falhaConexao;
  return resp.message || FEEDBACK.falhaConexao;
}

/** Erros cuja solução é o usuário LOGAR (ou reconfigurar) na página de Opções —
 * para esses, o painel promove "Fazer login" a ação primária. */
function erroExigeAbrirOpcoes(code) {
  if (!code) return false;
  return code === "AUTH_REQUIRED" || CODES_NAO_CONFIGURADO.has(code) || CODES_PERMISSAO.has(code);
}

function aplicarErro(resp) {
  state.phase = "error";
  state.message = mensagemDeErro(resp);
  state.errorDetail = resp ? `${resp.code || "ERRO"}: ${resp.message || "sem detalhe"}` : null;
  state.errorCode = (resp && resp.code) || null;
  state.erroAberturaConfiguracoes = null;
  if (resp && CODES_NAO_CONFIGURADO.has(resp.code)) state.crmConfigurado = false;
}

// ---------------------------------------------------------------------------
// Extração defensiva dos dados visíveis do perfil atual — nome, cargo/
// descrição e empresa. Fonte única: a <section> do cabeçalho principal
// ("top card") do perfil — nunca anúncios, "Mais perfis para você", janela de
// mensagens, publicações/repostagens ou a seção "Sobre".
//
// O LinkedIn atual não usa mais <h1> nem classes CSS estáveis para o nome
// (são tokens de build, ex.: "e6590096", trocam entre sessões) — por isso a
// extração abaixo nunca depende de classe como estratégia única: usa
// hierarquia de tags, posição visual (getBoundingClientRect) e href.
// ---------------------------------------------------------------------------
function limparEspacos(texto) {
  return (texto || "").replace(/\s+/g, " ").trim();
}

// Grau de conexão ("1º", "· 2º", "3º •") — hoje já vem em elemento próprio,
// separado do nome, mas alguma variação de marcação do LinkedIn pode ainda
// embuti-lo no textContent do heading; removido defensivamente.
function removerGrauConexao(texto) {
  return limparEspacos((texto || "").replace(/[•·]?\s*\d+\s*[ºªo°]\s*[•·]?/gi, ""));
}

const PALAVRAS_RUIDO_CABECALHO = new Set([
  "dados de contato",
  "contact info",
  "conectar",
  "connect",
  "seguir",
  "follow",
  "seguindo",
  "following",
  "enviar mensagem",
  "message",
  "mais",
  "more",
  "perfil aprimorado com premium",
]);
const PADRAO_CONTADOR_SOCIAL =
  /(conex[aã]o|conex[oõ]es|seguidor|following|connections?|followers?)/i;
const PADRAO_GRAU_CONEXAO_ISOLADO = /^[•·]?\s*\d+\s*[ºªo°]\s*[•·]?\s*$/;

// Boilerplate do cabeçalho que nunca pode ser confundido com cargo/empresa:
// contadores de conexão/seguidores, marcador de grau isolado, botões de ação
// ("Conectar", "Seguir"...) e o selo "Perfil aprimorado com Premium".
function pareceRuidoDeCabecalho(texto) {
  const t = texto.toLowerCase();
  if (PALAVRAS_RUIDO_CABECALHO.has(t)) return true;
  if (PADRAO_GRAU_CONEXAO_ISOLADO.test(texto)) return true;
  if (PADRAO_CONTADOR_SOCIAL.test(texto)) return true;
  if (/^\d+$/.test(texto)) return true;
  if (texto === "·" || texto === "•") return true;
  return false;
}

const PALAVRAS_INSTITUICAO_DE_ENSINO = [
  "university",
  "universidade",
  "faculdade",
  "college",
  "colégio",
  "colegio",
  "instituto",
  "institute",
  "school",
  "escola",
  "fundação getúlio vargas",
  "fundacao getulio vargas",
  " fgv",
  "academ",
  "polytechnic",
  "politécnic",
  "politecnic",
];

// Nunca usar instituição de ensino como empresa — cobre universidades,
// faculdades, colégios, institutos e cursos/certificações mencionados no
// cabeçalho (ex.: "Fundação Getúlio Vargas").
function pareceInstituicaoDeEnsino(texto) {
  const t = ` ${texto.toLowerCase()} `;
  return PALAVRAS_INSTITUICAO_DE_ENSINO.some((palavra) => t.includes(palavra));
}

// O nome do perfil é o heading (<h1> ou <h2> — o LinkedIn atual não usa mais
// <h1>) mais alto (menor "top") de fato visível dentro de <main>: sempre
// aparece antes de qualquer heading de seção ("Destaques", "Sobre",
// "Atividades" etc.), que ficam mais abaixo na página.
//
// "Topo mais alto" sozinho não basta (bug real, 2026-08-21: perfil de
// Salatiel Ferreira Junior extraído como "Conheça perfis Premium", nome de um
// card da barra lateral) — o layout em colunas do LinkedIn pode posicionar um
// heading da barra lateral (anúncios, "Conheça perfis Premium", "Pessoas que
// você talvez conheça" — todos dentro de <main>, ao lado do cabeçalho, não
// abaixo dele) com `top` MENOR que o nome real. Por isso o candidato também
// precisa estar na mesma coluna (menor `left`) que o heading mais à esquerda
// — a coluna principal do perfil sempre fica mais à esquerda que qualquer
// barra lateral, em qualquer layout do LinkedIn.
function acharHeadingDoNome() {
  const raiz = document.querySelector("main") || document.body;
  if (!raiz) return null;
  const candidatos = [...raiz.querySelectorAll("h1"), ...raiz.querySelectorAll("h2")].filter(
    (el) => limparEspacos(el.textContent) && el.getBoundingClientRect().top > 0,
  );
  if (!candidatos.length) return null;
  const menorLeft = Math.min(...candidatos.map((el) => el.getBoundingClientRect().left));
  const naColunaPrincipal = candidatos.filter(
    (el) => el.getBoundingClientRect().left - menorLeft < 100,
  );
  naColunaPrincipal.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  return naColunaPrincipal[0];
}

// Sobe da heading do nome até a <section> que contém o cabeçalho completo —
// fronteira que exclui, por construção, anúncios, "Mais perfis para você",
// janela de mensagens e publicações/repostagens (todos ficam fora dela).
function acharSecaoDoCabecalho(headingNome) {
  return headingNome.closest("section") || headingNome.parentElement;
}

// true se o elemento (ou algum ancestral, até a section) for um <a> cujo
// href aponte para empresa/vitrine/instituição de ensino — usado para
// remover esses badges do universo geral de candidatos ANTES de escolher o
// cargo. Sem isso, um badge de empresa/escola com texto mais longo que uma
// descrição curta poderia "roubar" a vaga de cargo (heurística do texto mais
// longo) e, pior, deixar a descrição real sobrando como candidata a empresa
// — cargo e empresa nunca podem depender do sucesso um do outro.
function estaDentroDeLinkDeBadge(el, secao) {
  let atual = el;
  while (atual && atual !== secao) {
    if (atual.tagName === "A") {
      const href = atual.getAttribute("href") || "";
      if (/\/(company|showcase|school|education)\//i.test(href)) return true;
    }
    atual = atual.parentElement;
  }
  return false;
}

// Todo elemento-folha (sem filhos) com texto e posição visível dentro da
// section do cabeçalho, exceto os que já pertencem a um link reconhecido de
// empresa/vitrine/instituição de ensino (esses são tratados só pela busca de
// href em extrairEmpresa) e exceto os que casam com palavra-chave de
// instituição de ensino (nunca podem ser cargo NEM empresa) — universo de
// candidatos para cargo/empresa.
//
// A exclusão por palavra-chave acontece AQUI, antes de escolher o cargo —
// achado real (perfil de Satya Nadella): o badge de escola "The University of
// Chicago Booth School of Business" (52 caracteres, sem href) é mais longo
// que o cargo real "Chairman and CEO at Microsoft" (30 caracteres) e venceria
// a heurística de "texto mais longo" se não fosse removido antes.
function coletarCandidatosDoCabecalho(secao, headingNome, nomeLimpo) {
  const vistos = new Set();
  const candidatos = [];
  for (const el of secao.querySelectorAll("*")) {
    if (el.children && el.children.length > 0) continue;
    if (el === headingNome) continue;
    if (estaDentroDeLinkDeBadge(el, secao)) continue;
    const texto = limparEspacos(el.textContent);
    if (!texto || texto === nomeLimpo) continue;
    if (pareceRuidoDeCabecalho(texto)) continue;
    if (pareceInstituicaoDeEnsino(texto)) continue;
    const top = el.getBoundingClientRect().top;
    if (top <= 0) continue;
    if (vistos.has(texto)) continue;
    vistos.add(texto);
    candidatos.push({ el, texto, top });
  }
  return candidatos;
}

// O link "Dados de contato" (abre um overlay, mesmo com a UI em qualquer
// idioma) fica sempre na mesma linha visual da localização do perfil — usar
// sua posição para excluir a localização (e tudo que vem depois: contador de
// conexões/seguidores, botões de ação, "Perfil aprimorado com Premium") é
// mais robusto do que tentar reconhecer nomes de cidade/país por texto.
function acharTopoDaLinhaDeLocalizacao(secao) {
  for (const a of secao.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (href.includes("/overlay/contact-info/")) return a.getBoundingClientRect().top;
  }
  return null;
}

// Cargo/descrição = o texto mais longo entre os candidatos restantes — na
// prática é sempre a linha logo abaixo do nome, preservada por completo
// (inclusive separadores "|"), nunca truncada.
function extrairCargo(candidatos) {
  let escolhido = null;
  for (const cand of candidatos) {
    if (!escolhido || cand.texto.length > escolhido.texto.length) escolhido = cand;
  }
  return escolhido;
}

// Textos de <a> do cabeçalho cujo href aponta para instituição de ensino
// (/school/ ou /education/) — nunca podem ser retornados como empresa, mesmo
// que passem pelo filtro de palavras-chave (ex.: nome de escola sem essas
// palavras no texto visível).
function textosDeInstituicaoPorHref(secao) {
  const textos = new Set();
  for (const a of secao.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (/\/(school|education)\//i.test(href)) {
      const texto = limparEspacos(a.textContent);
      if (texto) textos.add(texto);
    }
  }
  return textos;
}

// Empresa — prioridade explícita: 1) link /company/ no cabeçalho; 2) link
// /showcase/; 3) badge validado do cabeçalho (texto curto, sem palavra de
// instituição de ensino e sem href de /school//education/). Nunca inventa
// empresa: se nada passar a validação, o campo fica vazio para o usuário
// preencher manualmente.
function extrairEmpresa(secao, candidatosSemCargo) {
  const links = [...secao.querySelectorAll("a")];
  const linkCompany = links.find((a) => (a.getAttribute("href") || "").includes("/company/"));
  const linkShowcase = links.find((a) => (a.getAttribute("href") || "").includes("/showcase/"));
  for (const link of [linkCompany, linkShowcase]) {
    if (!link) continue;
    const texto = limparEspacos(link.getAttribute("aria-label") || link.textContent);
    if (texto && !pareceInstituicaoDeEnsino(texto)) {
      logDiag("EXTRACTION", "empresa via link /company|showcase/ do cabeçalho", texto);
      return texto;
    }
    logDiag(
      "EXTRACTION",
      "candidato a empresa rejeitado (link /company|showcase/ mas texto parece instituição de ensino)",
      texto,
    );
  }

  const textosInstituicao = textosDeInstituicaoPorHref(secao);
  const badges = [...candidatosSemCargo].sort((a, b) => a.top - b.top);
  for (const badge of badges) {
    if (badge.texto.length > 100) continue; // longo demais para ser nome de empresa/instituição
    if (textosInstituicao.has(badge.texto)) {
      logDiag(
        "EXTRACTION",
        "candidato a empresa rejeitado (href de /school//education/)",
        badge.texto,
      );
      continue;
    }
    if (pareceInstituicaoDeEnsino(badge.texto)) {
      logDiag(
        "EXTRACTION",
        "candidato a empresa rejeitado (palavra-chave de instituição de ensino)",
        badge.texto,
      );
      continue;
    }
    logDiag("EXTRACTION", "empresa via badge validado do cabeçalho", badge.texto);
    return badge.texto;
  }
  logDiag(
    "EXTRACTION",
    "nenhuma empresa identificável com segurança no cabeçalho — campo deixado vazio",
  );
  return "";
}

function extractLinkedinProfileData() {
  const headingNome = acharHeadingDoNome();
  if (!headingNome) {
    logDiag(
      "EXTRACTION",
      "nenhum heading de nome encontrado em <main> — DOM ainda não carregou ou LinkedIn mudou a estrutura",
    );
    return { nome: "", cargo: "", empresa: "" };
  }
  const nome = removerGrauConexao(limparEspacos(headingNome.textContent));
  logDiag(
    "EXTRACTION",
    nome ? "nome via heading mais alto de <main>" : "heading de nome encontrado mas sem texto",
    nome,
  );

  const secao = acharSecaoDoCabecalho(headingNome);
  if (!secao) {
    logDiag(
      "EXTRACTION",
      "não foi possível delimitar a section do cabeçalho — cargo/empresa ficam vazios",
    );
    return { nome, cargo: "", empresa: "" };
  }

  let candidatos = coletarCandidatosDoCabecalho(secao, headingNome, nome);
  const localizacaoTop = acharTopoDaLinhaDeLocalizacao(secao);
  if (localizacaoTop !== null) {
    const TOLERANCIA_PX = 4;
    // mantém só o que está estritamente ACIMA da linha de localização/"Dados
    // de contato" — remove a própria localização e tudo que vem depois.
    candidatos = candidatos.filter((c) => c.top < localizacaoTop - TOLERANCIA_PX);
  }

  const cargoCand = extrairCargo(candidatos);
  const cargo = cargoCand ? cargoCand.texto : "";
  logDiag(
    "EXTRACTION",
    cargoCand
      ? "cargo via texto mais longo do cabeçalho"
      : "nenhum texto de cargo encontrado no cabeçalho",
    cargo,
  );

  const candidatosSemCargo = candidatos.filter((c) => c !== cargoCand);
  const empresa = extrairEmpresa(secao, candidatosSemCargo);

  return {
    nome: limparEspacos(nome),
    cargo: limparEspacos(cargo),
    empresa: limparEspacos(empresa),
  };
}

// ---------------------------------------------------------------------------
// Widget (botão flutuante + painel) — criado uma vez, atualizado por render()
// ---------------------------------------------------------------------------
// CAUSA RAIZ DA REGRESSÃO (restauração desta tarefa): uma versão anterior
// passou a montar o botão/painel dentro de um Shadow DOM, com o CSS
// carregado de forma ASSÍNCRONA via fetch(chrome.runtime.getURL("panel.css"))
// dentro de carregarEstiloPainel(). Isso troca a entrega de CSS síncrona e
// garantida (content_scripts.css do manifest, aplicada pelo próprio Chrome
// antes do content script rodar) por uma corrida: o elemento é criado e
// anexado ao <body> sem NENHUM estilo até essa promise resolver — sem
// position:fixed/z-index, o botão renderiza como um <div> comum no fluxo
// normal da página, no fim de um <body> do LinkedIn (tipicamente muito
// longo), o que na prática equivale a "nenhum botão aparece". Restaurado
// para o mecanismo comprovado: elemento único no DOM normal (nunca Shadow
// DOM), estilizado pelo content_scripts.css declarado no manifest (ver
// manifest.json) — aplicado pelo Chrome de forma síncrona, sem depender de
// fetch/rede/timing. Único elemento da extensão no documento — nunca um
// segundo elemento, nunca um atributo em html/head/body.
function garantirWidget() {
  if (widgetRoot) {
    // Confirma que o widget ainda está de verdade no documento antes de
    // reaproveitar — o LinkedIn (SPA) pode, em transições raras, substituir
    // todo o conteúdo de <body> e levar o widget junto. Sem esta checagem,
    // widgetRoot continuaria "preenchido" em memória (órfão, fora do DOM) e o
    // widget desapareceria para sempre, sem nenhum sinal.
    const aindaPresente =
      typeof document.getElementById === "function" &&
      document.getElementById("mineops-crm-widget");
    if (aindaPresente) return widgetRoot;
    logDiag("LAUNCHER", "garantirWidget(): widget anterior não está mais no documento — recriando");
    widgetRoot = null;
  }
  logDiag("LAUNCHER", "garantirWidget(): criando botão CRM");

  // Defensivo (reinjeção acidental do content script, ex.: extensão recarregada
  // sem refresh da página): nunca deixa dois widgets, mesmo que widgetRoot em
  // memória tenha se perdido por algum motivo.
  if (typeof document.getElementById === "function") {
    const antigo = document.getElementById("mineops-crm-widget");
    if (antigo && typeof antigo.remove === "function") antigo.remove();
  }

  const root = document.createElement("div");
  root.id = "mineops-crm-widget";
  root.innerHTML = `
    <div id="mineops-crm-abordagem-linha" hidden>
      <select id="mineops-crm-abordagem-idioma" aria-label="Idioma da mensagem de abordagem" title="Idioma da mensagem">
        <option value="Português">PT</option>
        <option value="Espanhol">ES</option>
        <option value="Inglês">EN</option>
      </select>
      <button id="mineops-crm-copiar-abordagem" type="button" aria-label="Copiar mensagem de abordagem pós-aceite" title="Copiar mensagem de abordagem pós-aceite (nome + empresa do perfil, no idioma selecionado)">Copiar abordagem</button>
    </div>
    <div id="mineops-crm-convite-reuniao-linha" hidden>
      <select id="mineops-crm-convite-reuniao-idioma" aria-label="Idioma do convite para reunião" title="Idioma da mensagem">
        <option value="Português">PT</option>
        <option value="Espanhol">ES</option>
        <option value="Inglês">EN</option>
      </select>
      <button id="mineops-crm-copiar-convite-reuniao" type="button" aria-label="Copiar convite para reunião" title="Copiar convite para reunião (nome + empresa do perfil, no idioma selecionado)">Copiar Convite Reunião</button>
    </div>
    <div id="mineops-crm-convite-linha" hidden>
      <select id="mineops-crm-convite-idioma" aria-label="Idioma da mensagem de convite" title="Idioma da mensagem">
        <option value="Português">PT</option>
        <option value="Espanhol">ES</option>
        <option value="Inglês">EN</option>
      </select>
      <button id="mineops-crm-copiar-convite" type="button" aria-label="Copiar mensagem de pedido de conexão" title="Copiar mensagem de pedido de conexão (nome + empresa do perfil, no idioma selecionado)">Copiar convite</button>
    </div>
    <button id="mineops-crm-toggle" type="button" aria-label="Abrir MineOps CRM" title="MineOps CRM — abrir painel">CRM</button>
    <div id="mineops-crm-panel" hidden>
      <div id="mineops-crm-panel-header">
        <span>MineOps CRM</span>
        <div id="mineops-crm-panel-header-acoes">
          <button id="mineops-crm-mensagens-abrir" type="button" aria-label="Mensagens — editar textos dos botões de copiar" title="Mensagens — editar textos dos botões de copiar">✎</button>
          <button id="mineops-crm-minimizar" type="button" aria-label="Minimizar">&minus;</button>
          <button id="mineops-crm-close" type="button" aria-label="Fechar">&times;</button>
        </div>
      </div>
      <div id="mineops-crm-panel-body"></div>
    </div>
  `;
  // Nunca document.documentElement — o widget é filho de <body>, não de <html>.
  document.body.appendChild(root);
  widgetRoot = root;

  root.querySelector("#mineops-crm-toggle").addEventListener("click", onToggleClick);
  root.querySelector("#mineops-crm-copiar-convite").addEventListener("click", onCopiarConviteClick);
  root
    .querySelector("#mineops-crm-convite-idioma")
    .addEventListener("change", onConviteIdiomaChange);
  root
    .querySelector("#mineops-crm-copiar-abordagem")
    .addEventListener("click", onCopiarAbordagemClick);
  root
    .querySelector("#mineops-crm-abordagem-idioma")
    .addEventListener("change", onAbordagemIdiomaChange);
  root
    .querySelector("#mineops-crm-copiar-convite-reuniao")
    .addEventListener("click", onCopiarConviteReuniaoClick);
  root
    .querySelector("#mineops-crm-convite-reuniao-idioma")
    .addEventListener("change", onConviteReuniaoIdiomaChange);
  root
    .querySelector("#mineops-crm-mensagens-abrir")
    .addEventListener("click", onAbrirEditorMensagens);
  root.querySelector("#mineops-crm-close").addEventListener("click", () => setPanelOpen(false));
  root.querySelector("#mineops-crm-minimizar").addEventListener("click", onMinimizarClick);
  root.querySelector("#mineops-crm-panel-header").addEventListener("click", (ev) => {
    if (state.minimizado && !ev.target.closest("button")) onMinimizarClick();
  });
  root.querySelector("#mineops-crm-panel-body").addEventListener("click", onPanelBodyClick);
  root.querySelector("#mineops-crm-panel-body").addEventListener("change", onPanelBodyChange);
  root.querySelector("#mineops-crm-panel-body").addEventListener("input", onPanelBodyInput);

  logDiag("LAUNCHER", "garantirWidget(): botão CRM criado e anexado a document.body");
  return root;
}

/**
 * Último recurso: se a inicialização (ou qualquer chamada posterior de
 * garantirWidget/onLocationChange) lançar uma exceção não tratada, mostra um
 * aviso minimalista — sem depender de Shadow DOM, panel.css ou de qualquer
 * outra parte de garantirWidget, já que qualquer uma delas pode ser a própria
 * causa da falha — em vez de a extensão simplesmente não aparecer sem
 * nenhum sinal (achado central desta auditoria).
 */
function montarPainelDeErroFatal(err) {
  console.error("[EC-CRM-EXT] erro fatal na extensão", err);
  try {
    if (document.getElementById("mineops-crm-erro-fatal")) return;
    const aviso = document.createElement("div");
    aviso.id = "mineops-crm-erro-fatal";
    aviso.setAttribute(
      "style",
      [
        "position:fixed",
        "bottom:16px",
        "right:16px",
        "z-index:2147483647",
        "background:#b42318",
        "color:#fff",
        "padding:8px 12px",
        "border-radius:8px",
        "font:12px/1.4 -apple-system,Segoe UI,Arial,sans-serif",
        "max-width:280px",
        "box-shadow:0 2px 8px rgba(0,0,0,.35)",
      ].join(";"),
    );
    aviso.textContent =
      "MineOps CRM: erro ao carregar a extensão nesta página. Veja o console (prefixo [EC-CRM-EXT]).";
    document.body.appendChild(aviso);
  } catch (fallbackErr) {
    // Não há mais nenhum recurso seguro a tentar — só registra e desiste.
    console.error("[EC-CRM-EXT] falha até no painel de erro mínimo", fallbackErr);
  }
}

// Seção 11 do pedido: nenhuma mensagem técnica permanece na interface normal
// (removido o antigo elemento "#mineops-crm-diagnostico" do painel) — em modo
// de desenvolvimento (DIAGNOSTICO=true), o mesmo snapshot vai só para o
// console, nunca para a UI visível ao usuário. Nunca inclui token, chave ou
// qualquer credencial.
function atualizarDiagnostico() {
  if (!DIAGNOSTICO || !widgetRoot) return;
  const rotuloTriState = (valor) => (valor === null ? "ainda não sabe" : valor ? "sim" : "não");
  logDiag("DIAGNOSTICO", {
    url: state.currentUrl ? "suportada" : "não suportada",
    background: rotuloTriState(state.backgroundAcessivel),
    crmConfigurado: rotuloTriState(state.crmConfigurado),
    fase: state.phase,
    widgetMontado: rotuloTriState(estaWidgetMontado()),
  });
}

// Chave própria da MineOps (ver mesmo cuidado de nomenclatura em background.js)
// — só guarda um booleano trivial (aberto/fechado), nunca dado sensível.
const STORAGE_KEY_PANEL_OPEN = "mineops_crm_panel_open";

function persistirPanelOpen(open) {
  // Best-effort: nunca bloqueia a UI por isto, nunca lança se chrome.storage
  // não existir por algum motivo (ex.: contexto de teste/sandbox).
  try {
    chrome.storage?.local?.set?.({ [STORAGE_KEY_PANEL_OPEN]: open });
  } catch (err) {
    logDiag("PANEL", "falha ao persistir estado do painel (não crítico)", err);
  }
}

function setPanelOpen(open) {
  state.panelOpen = open;
  if (open) state.minimizado = false;
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  if (painel) painel.hidden = !open;
  aplicarClasseMinimizado();
  persistirPanelOpen(open);
  // "Copiar convite"/"Copiar abordagem"/"Copiar Convite Reunião" nunca ficam
  // visíveis com o painel aberto (ver atualizarBotaoCopiarConvite e as duas
  // funções irmãs) — setPanelOpen não passa por renderPanel(), então precisa
  // atualizar isto sozinho, na hora.
  atualizarBotaoCopiarAbordagem();
  atualizarBotaoCopiarConviteReuniao();
  atualizarBotaoCopiarConvite();
}

/** Restaura, ao iniciar, se o painel estava aberto na última vez (best-effort,
 * nunca bloqueia a criação do widget — chamado depois de garantirWidget()). */
function restaurarPanelOpen() {
  try {
    chrome.storage?.local?.get?.([STORAGE_KEY_PANEL_OPEN], (res) => {
      if (res && res[STORAGE_KEY_PANEL_OPEN]) {
        setPanelOpen(true);
        if (state.phase === "idle") consultarContatoAtual();
      }
    });
  } catch (err) {
    logDiag("PANEL", "falha ao restaurar estado do painel (não crítico)", err);
  }
}

function onMinimizarClick() {
  state.minimizado = !state.minimizado;
  aplicarClasseMinimizado();
}

function aplicarClasseMinimizado() {
  const painel = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel");
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  const btnMin = widgetRoot && widgetRoot.querySelector("#mineops-crm-minimizar");
  if (!painel || !corpo) return;
  corpo.hidden = state.minimizado;
  painel.classList.toggle("minimizado", state.minimizado);
  if (btnMin) btnMin.innerHTML = state.minimizado ? "&#9633;" : "&minus;";
}

function onToggleClick() {
  const abrirAgora = !state.panelOpen;
  setPanelOpen(abrirAgora);
  if (abrirAgora) {
    // Abrir o painel força atualização das listas: é o momento em que o usuário
    // vai escolher empresa, e ver uma lista velha aqui é o sintoma que o
    // refresh sob demanda existe para eliminar.
    garantirEmpresasCarregadas({ forcar: true });
    garantirCrmAppUrlCarregada();
    if (state.phase === "idle") consultarContatoAtual();
  }
}

/**
 * Pede ao background para abrir a página de Opções (onde fica o login).
 *
 * Por que o login NÃO fica dentro deste painel: o content script compartilha o
 * DOM com a página do LinkedIn. Um campo de senha montado aqui poderia ser
 * lido pelo JavaScript da própria página. Credencial só é digitada em
 * `options.html`, que é uma página de extensão isolada da página visitada.
 */
async function abrirConfiguracoes() {
  const resposta = await enviarMensagem({ type: "OPEN_OPTIONS_PAGE" });
  if (resposta && resposta.ok) return;
  // Último recurso: o painel avisa em vez de o clique morrer em silêncio
  // (era exatamente o sintoma do bug: clicar e nada acontecer).
  logDiag("PANEL", "não foi possível abrir as opções", resposta);
  state.erroAberturaConfiguracoes =
    (resposta && resposta.message) ||
    "Não foi possível abrir as configurações. Clique no ícone da extensão > Opções.";
  renderPanel();
}

function onPanelBodyClick(evento) {
  const alvo = evento.target.closest("[data-action]");
  if (!alvo) return;
  const acao = alvo.getAttribute("data-action");

  if (acao === "abrir-configuracoes") {
    // NUNCA chamar chrome.runtime.openOptionsPage() aqui: essa função não
    // existe em content script (só um subconjunto de chrome.runtime é exposto),
    // então a chamada lançava TypeError e o clique não fazia absolutamente
    // nada — bug real relatado. Quem abre a página de opções é o background.
    abrirConfiguracoes();
    return;
  }
  // Editor de Mensagens (Seção 4) — ações próprias, fora do guard de
  // state.busy abaixo (state.busy é do fluxo de resolução do CONTATO; o
  // editor tem seu próprio `state.modelosMensagem.salvando`).
  if (acao === "mensagens-fechar") {
    onFecharEditorMensagens();
    return;
  }
  if (acao === "mensagens-salvar") {
    salvarModeloMensagemAtual();
    return;
  }
  if (acao === "mensagens-cancelar") {
    cancelarEdicaoModeloMensagemAtual();
    return;
  }
  if (acao === "mensagens-restaurar") {
    restaurarModeloMensagemPadrao();
    return;
  }
  if (acao === "mensagens-inserir-placeholder") {
    inserirPlaceholderModeloMensagem(alvo.getAttribute("data-placeholder") || "");
    return;
  }
  if (state.busy) return;

  if (acao === "consultar-novamente") {
    // Bug real corrigido nesta tarefa: uma vez que a detecção de
    // relacionamento (convite/aceite) desistia ("indeterminado", teto de
    // tentativas/tempo atingido, ou "erro") para o perfil ATUAL,
    // `iniciarObservacaoRelacionamento` recusava reabrir (guard de fase
    // terminal) mesmo que o usuário clicasse "Atualizar verificação" — só
    // sair do perfil e voltar reiniciava. Resetar aqui para "ocioso" antes de
    // consultar de novo permite que o clique manual force uma nova
    // observação sem precisar navegar para outro perfil e voltar. Nunca
    // reseta "confirmado"/"sincronizado" (já teve sucesso) nem "aguardando"
    // (observação já em andamento).
    if (
      state.relacionamento &&
      (state.relacionamento.fase === "indeterminado" || state.relacionamento.fase === "erro")
    ) {
      pararObservacaoRelacionamento();
      state.relacionamento = { fase: "ocioso", mensagem: null };
    }
    consultarContatoAtual();
    return;
  }
  if (acao === "cadastrar") {
    cadastrarContatoAtual();
    return;
  }
  if (acao === "reagendar") {
    reagendarFollowupContatoAtual();
    return;
  }
  if (acao === "verificar-aceite") {
    registrarVerificacaoAceiteContatoAtual();
    return;
  }
  if (acao === "recarregar-jornada") {
    state.jornadaErro = null;
    renderPanel();
    carregarJornada();
    return;
  }
  if (acao === "salvar-observacoes") {
    salvarObservacoesContatoAtual();
    return;
  }
  if (acao === "sincronizar-linkedin") {
    state.sincronizarPendente = true;
    state.sincronizarErro = null;
    renderPanel();
    return;
  }
  if (acao === "sincronizar-cancelar") {
    state.sincronizarPendente = false;
    state.sincronizarErro = null;
    renderPanel();
    return;
  }
  if (acao === "sincronizar-confirmar") {
    sincronizarLinkedinContatoAtual();
    return;
  }
  if (acao && acao.startsWith("status:")) {
    const novoStatus = acao.slice("status:".length);
    if (novoStatus === "Perdido") {
      if (state.contact && novoStatus === state.contact.status) return; // já é Perdido, no-op
      state.perdaPendente = { motivos: [], observacao: "" };
      renderPanel();
      return;
    }
    atualizarStatusContatoAtual(novoStatus);
    return;
  }
  if (acao === "perda-cancelar") {
    state.perdaPendente = null;
    renderPanel();
    return;
  }
  if (acao === "perda-confirmar") {
    confirmarPerdaContatoAtual();
    return;
  }
  if (acao && acao.startsWith("perda-motivo:")) {
    const motivo = acao.slice("perda-motivo:".length);
    if (!state.perdaPendente) return;
    const marcados = state.perdaPendente.motivos;
    state.perdaPendente.motivos = marcados.includes(motivo)
      ? marcados.filter((m) => m !== motivo)
      : [...marcados, motivo];
    renderPanel();
  }
}

function onPanelBodyChange(evento) {
  const alvo = evento.target;
  // --- Editor de Mensagens — trocar Modelo/Idioma recarrega o textarea a
  // partir do texto EFETIVO da nova seleção (override, se existir, senão o
  // padrão) — qualquer edição não salva do template anterior é descartada
  // (mesmo princípio de "trocar a seleção invalida a edição em andamento"). ---
  if (alvo.id === "mineops-crm-mensagens-tipo") {
    state.modelosMensagem.tipoSelecionado = alvo.value;
    carregarRascunhoDaSelecaoAtual();
    renderPanel();
    return;
  }
  if (alvo.id === "mineops-crm-mensagens-idioma") {
    state.modelosMensagem.idiomaSelecionado = alvo.value;
    carregarRascunhoDaSelecaoAtual();
    renderPanel();
    return;
  }
  // --- Formulário de cadastro (contato novo) — só atualiza state, o envio
  // real acontece no clique em "Cadastrar no CRM" (cadastrarContatoAtual). ---
  if (alvo.id === "mineops-crm-empresa-select") {
    state.empresaEscolha = alvo.value;
    renderPanel();
    // Refaz a resolução do contato IMEDIATAMENTE com a empresa escolhida
    // (Seção 1 do pedido) — nunca exige fechar/reabrir o painel. Só dispara
    // para uma empresa REAL (não "" nem "+ Criar nova empresa": não há nada
    // pra buscar por uma empresa que ainda não existe).
    if (alvo.value && alvo.value !== OPCAO_NOVA_EMPRESA) {
      reresolverContatoAoSelecionarEmpresa(alvo.value);
    }
    return;
  }
  if (alvo.id === "mineops-crm-prioridade-select-novo") {
    state.prioridadeEscolha = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-responsavel-select-novo") {
    state.responsavelEscolha = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-followup-novo") {
    state.followupEscolha = alvo.value;
    return;
  }
  // --- Edição de contato EXISTENTE — mesmo padrão de prioridade/status:
  // salva imediatamente no CRM ao trocar o valor, sem etapa de "salvar depois". ---
  if (alvo.id === "mineops-crm-prioridade-select" && state.contact) {
    alterarPrioridadeContatoAtual(alvo.value);
    return;
  }
  if (alvo.id === "mineops-crm-area-editar" && state.contact) {
    atualizarCampoContatoAtual({ area: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-senioridade-editar" && state.contact) {
    atualizarCampoContatoAtual({ senioridade: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-perda-observacao" && state.perdaPendente) {
    state.perdaPendente.observacao = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-empresa-select-editar" && state.contact) {
    atualizarCampoContatoAtual({ empresaId: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-responsavel-select" && state.contact) {
    atualizarCampoContatoAtual({ responsavelId: alvo.value });
    return;
  }
  if (alvo.id === "mineops-crm-followup-editar" && state.contact) {
    atualizarCampoContatoAtual({ proximoFollowup: alvo.value });
  }
}

// Digitar no textarea NUNCA aciona renderPanel() — reconstruiria o HTML e
// derrubaria o foco/cursor a cada tecla. Só atualiza o estado em memória e um
// indicador textual pontual, direto no DOM (sem rebuild da árvore).
function onPanelBodyInput(evento) {
  const alvo = evento.target;
  if (alvo.id === "mineops-crm-mensagens-texto") {
    state.modelosMensagem.rascunho = alvo.value;
    state.modelosMensagem.rascunhoSujo = true;
    // Atualiza só o preview e os botões (DOM direto) — nunca renderPanel()
    // aqui, que reconstruiria o HTML e derrubaria o foco/cursor a cada tecla.
    atualizarPreviewModeloMensagem();
    if (widgetRoot) {
      const salvar = widgetRoot.querySelector('[data-action="mensagens-salvar"]');
      const cancelar = widgetRoot.querySelector('[data-action="mensagens-cancelar"]');
      if (salvar) salvar.disabled = !alvo.value.trim();
      if (cancelar) cancelar.disabled = false;
    }
    return;
  }
  if (alvo.id === "mineops-crm-observacoes") {
    state.observacoesEditadas = alvo.value;
    const original = (state.contact && state.contact.observacoes) || "";
    state.observacoesEstado = alvo.value === original ? "salvo" : "alterado";
    state.observacoesErro = null;
    atualizarIndicadorObservacoes();
    return;
  }
  if (alvo.id === "mineops-crm-observacoes-novo") {
    state.observacoesNovoContato = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-nome-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.nome = alvo.value;
    atualizarBotaoCadastrar();
    return;
  }
  if (alvo.id === "mineops-crm-cargo-novo") {
    state.extractionEditadoManualmente = true;
    if (state.extracted) state.extracted.cargo = alvo.value;
    return;
  }
  if (alvo.id === "mineops-crm-area-novo") {
    state.areaEscolha = alvo.value;
  }
}

function atualizarIndicadorObservacoes() {
  const el = widgetRoot && widgetRoot.querySelector("#mineops-crm-obs-estado");
  if (el) el.textContent = rotuloEstadoObservacoes(state.observacoesEstado);
}

// Espelha o estado de "nome válido" no botão Cadastrar/aviso sem re-renderizar
// o painel inteiro (mesmo motivo do textarea de observações: um rebuild a
// cada tecla derrubaria o foco do campo).
function atualizarBotaoCadastrar() {
  if (!widgetRoot) return;
  const nomeValido = Boolean(
    state.extracted && state.extracted.nome && state.extracted.nome.trim(),
  );
  const botao = widgetRoot.querySelector('[data-action="cadastrar"]');
  const aviso = widgetRoot.querySelector("#mineops-crm-aviso-nome");
  if (botao) botao.disabled = state.busy || !nomeValido;
  if (aviso) aviso.hidden = nomeValido;
}

function rotuloEstadoObservacoes(estado) {
  if (estado === "alterado") return "Alterado";
  if (estado === "salvando") return "Salvando…";
  if (estado === "erro") return "Erro ao salvar";
  return "Salvo";
}

// ---------------------------------------------------------------------------
// Dados auxiliares (empresas, config) — carregados uma vez, reaproveitados
// entre trocas de perfil (não dependem do perfil aberto).
// ---------------------------------------------------------------------------
// Promise em andamento (não só a flag `empresasCarregadas`) — sem isso, dois
// chamadores quase simultâneos (ex.: onToggleClick + consultarContatoAtual no
// mesmo abrir de painel) passavam pela guarda antes da 1ª resposta gravar a
// flag, disparando 2 mensagens LIST_EMPRESAS idênticas (achado da auditoria
// de performance).
let empresasCarregandoPromise = null;
/**
 * `forcar: true` ignora o cache do service worker (TTL) e busca agora — usado
 * quando o usuário ABRE o seletor de empresas, momento em que ver uma lista
 * velha é inaceitável (empresa criada no CRM web não aparecia por até 90s).
 * Sem `forcar`, mantém o comportamento leve de "carrega uma vez e reaproveita".
 */
async function garantirEmpresasCarregadas({ forcar = false } = {}) {
  if (state.empresasCarregadas && !forcar) return;
  if (empresasCarregandoPromise) return empresasCarregandoPromise;
  empresasCarregandoPromise = (async () => {
    const resp = await enviarMensagem({ type: "LIST_EMPRESAS", forcar });
    if (resp.ok) {
      state.empresas = resp.empresas || [];
      state.empresasCarregadas = true;
    }
  })();
  try {
    await empresasCarregandoPromise;
  } finally {
    empresasCarregandoPromise = null;
  }
}

/** Mesmo padrão de cache de garantirEmpresasCarregadas (inclusive a proteção
 * contra chamadas concorrentes) — Seção 4/5 do pedido (responsável passa a
 * ser editável, tanto no cadastro quanto na edição). */
let responsaveisCarregandoPromise = null;
async function garantirResponsaveisCarregados() {
  if (state.responsaveisCarregadas) return;
  if (responsaveisCarregandoPromise) return responsaveisCarregandoPromise;
  responsaveisCarregandoPromise = (async () => {
    const resp = await enviarMensagem({ type: "LIST_RESPONSAVEIS" });
    if (resp.ok) {
      state.responsaveis = resp.responsaveis || [];
      state.responsaveisCarregadas = true;
    }
  })();
  try {
    await responsaveisCarregandoPromise;
  } finally {
    responsaveisCarregandoPromise = null;
  }
}

async function garantirCrmAppUrlCarregada() {
  const resp = await enviarMensagem({ type: "GET_EXTENSION_CONFIG" });
  if (resp.ok) state.crmAppUrl = resp.crmAppUrl || "";
}

// ---------------------------------------------------------------------------
// Render — produz o HTML do corpo do painel a partir do estado atual
// ---------------------------------------------------------------------------
function escapeHtml(texto) {
  return String(texto == null ? "" : texto).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

function renderBotoesStatus(statusAtual) {
  // normalizarStatusParaExibicao: se o contato ainda tiver a grafia ANTIGA salva
  // (banco não migrado — "Mensagem enviada"/"Segunda mensagem enviada"), o botão
  // equivalente novo continua realçado como "ativo" em vez de nenhum bater.
  const statusExibicao = normalizarStatusParaExibicao(statusAtual);
  return STATUS_OFICIAIS.map((s) => {
    const ativo = s === statusExibicao;
    return `<button type="button" class="mineops-crm-status-btn${ativo ? " ativo" : ""}" data-action="status:${escapeHtml(s)}" ${state.busy ? "disabled" : ""}>${escapeHtml(s)}</button>`;
  }).join("");
}

/**
 * Gate de motivo estruturado antes de confirmar "Perdido" — mesma lista
 * MOTIVOS_PERDA/MOTIVO_PERDA_LABEL do CRM (gerada a partir de situacao.ts,
 * npm run sync:extension-status — nunca uma lista paralela). Renderizado no
 * lugar dos botões de status enquanto state.perdaPendente existir.
 */
function renderMotivoPerdaPendente() {
  const pendente = state.perdaPendente;
  const valido = pendente.motivos.length > 0;
  const checkboxes = MOTIVOS_PERDA.map((m) => {
    const marcado = pendente.motivos.includes(m);
    return `
      <label class="mineops-crm-perda-motivo">
        <input type="checkbox" data-action="perda-motivo:${escapeHtml(m)}" ${marcado ? "checked" : ""} ${state.busy ? "disabled" : ""} />
        ${escapeHtml(MOTIVO_PERDA_LABEL[m] || m)}
      </label>`;
  }).join("");
  return `
    <div class="mineops-crm-perda-pendente">
      <div class="mineops-crm-label">Motivo da perda *</div>
      <div class="mineops-crm-perda-motivos">${checkboxes}</div>
      <textarea id="mineops-crm-perda-observacao" class="mineops-crm-textarea" placeholder="Observação (opcional)" ${state.busy ? "disabled" : ""}>${escapeHtml(pendente.observacao)}</textarea>
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="perda-confirmar" ${!valido || state.busy ? "disabled" : ""}>Confirmar perda</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="perda-cancelar" ${state.busy ? "disabled" : ""}>Cancelar</button>
      </div>
    </div>`;
}

function renderSelectPrioridade(id, valorAtual, disabled) {
  const opcoes = PRIORIDADE_OFICIAIS.map(
    (p) =>
      `<option value="${escapeHtml(p)}" ${p === valorAtual ? "selected" : ""}>${escapeHtml(p)}</option>`,
  ).join("");
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>${opcoes}</select>`;
}

/**
 * Select restrito às áreas oficiais (AREAS_OFICIAIS, gerado de constants.ts)
 * — achado da auditoria de classificação multilíngue: este campo era um
 * <input type="text"> 100% livre, sem nenhuma validação, então contatos
 * criados/editados pela extensão podiam gravar `area` com qualquer texto,
 * fora das 6 categorias reais + "Outro" — o que fazia esses contatos nunca
 * aparecerem em nenhum filtro de Área do CRM (o filtro é um .in() estrito
 * contra a lista oficial). `valorAtual` já vem sugerido a partir do cargo
 * (sugerirAreaPorCargo, mesmo dicionário do CRM) — o usuário pode trocar
 * para qualquer outra opção oficial, mas nunca digitar um valor fora dela.
 */
function renderSelectArea(id, valorAtual, disabled) {
  const opcoes = AREAS_OFICIAIS.map(
    (a) =>
      `<option value="${escapeHtml(a)}" ${a === valorAtual ? "selected" : ""}>${escapeHtml(a)}</option>`,
  ).join("");
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>${opcoes}</select>`;
}

/**
 * Select de empresa reutilizável tanto no cadastro (com opção "+ criar nova",
 * quando há um nome detectado no LinkedIn) quanto na edição de um contato já
 * existente (sem essa opção — corrigir a empresa de um contato existente só
 * associa a uma empresa já cadastrada, nunca cria uma nova por aqui). `id` e
 * `valorAtual` explícitos (em vez de ler state.empresaEscolha direto) para o
 * mesmo componente servir aos dois modos sem estado cruzado entre eles.
 */
function renderSelectEmpresa(id, valorAtual, nomeDetectado, disabled) {
  const opcoesEmpresas = [...state.empresas]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(
      (e) =>
        `<option value="${escapeHtml(e.id)}" ${valorAtual === e.id ? "selected" : ""}>${escapeHtml(e.nome)}</option>`,
    )
    .join("");
  const opcaoNova = nomeDetectado
    ? `<option value="${OPCAO_NOVA_EMPRESA}" ${valorAtual === OPCAO_NOVA_EMPRESA ? "selected" : ""}>+ Criar nova empresa: ${escapeHtml(nomeDetectado)}</option>`
    : "";
  return `
    <select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>
      <option value="" ${valorAtual === "" ? "selected" : ""}>— Nenhuma empresa —</option>
      ${opcaoNova}
      ${opcoesEmpresas}
    </select>
    ${
      valorAtual === OPCAO_NOVA_EMPRESA
        ? `<div class="mineops-crm-aviso">Uma nova empresa "${escapeHtml(nomeDetectado)}" será criada e vinculada a este contato.</div>`
        : ""
    }
  `;
}

/** Select de responsável — Seção 4/5 do pedido: dropdown com responsáveis
 * REAIS do CRM (nunca hardcodado), sempre com "Sem responsável" disponível. */
function renderSelectResponsavel(id, valorAtual, disabled) {
  const opcoes = [...state.responsaveis]
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(
      (r) =>
        `<option value="${escapeHtml(r.id)}" ${valorAtual === r.id ? "selected" : ""}>${escapeHtml(r.nome)}</option>`,
    )
    .join("");
  return `
    <select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>
      <option value="" ${!valorAtual ? "selected" : ""}>— Sem responsável —</option>
      ${opcoes}
    </select>
  `;
}

const PLACEHOLDER_OBSERVACOES =
  "Registre contexto, interesse, próximos passos ou informações relevantes.";

/** Valor a exibir no textarea de um contato EXISTENTE — prefere o draft local
 * não salvo (observacoesEditadas) sobre o valor do servidor, para nunca
 * perder uma edição em andamento quando o painel é re-renderizado por causa
 * de outra ação (status, prioridade, reagendar, etc.). */
function valorObservacoesAtual(contact) {
  if (state.observacoesEditadas !== null) return state.observacoesEditadas;
  return (contact && contact.observacoes) || "";
}

function renderTextareaObservacoes({ id, valor, disabled }) {
  // Conteúdo escapado (nunca innerHTML de texto não confiável) — trata
  // observações sempre como texto puro, mesmo que contenha HTML digitado.
  return `<textarea id="${id}" class="mineops-crm-textarea" placeholder="${escapeHtml(PLACEHOLDER_OBSERVACOES)}" ${disabled ? "disabled" : ""}>${escapeHtml(valor)}</textarea>`;
}

/** true só quando crmAppUrl é uma URL http(s) sintaticamente válida — nunca
 * monta um href quebrado a partir de um valor salvo incorretamente. */
function crmAppUrlValida() {
  if (!state.crmAppUrl) return false;
  try {
    const u = new URL(state.crmAppUrl);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function renderLinkAbrirNoCrm(contatoId) {
  if (!crmAppUrlValida()) {
    return `
      <div class="mineops-crm-aviso">
        URL do CRM não configurada ou inválida — "Abrir no CRM" desabilitado.
        <button type="button" class="mineops-crm-btn-secundario" data-action="abrir-configuracoes">Abrir configurações</button>
      </div>
    `;
  }
  const href = `${state.crmAppUrl.replace(/\/+$/, "")}/contatos/${encodeURIComponent(contatoId)}`;
  return `<a class="mineops-crm-link-crm" href="${escapeHtml(href)}" target="_blank" rel="noreferrer">Abrir no CRM ↗</a>`;
}

function renderErro() {
  // Quando o problema é sessão/configuração, a ação útil é UMA: abrir as
  // Opções e logar. Ela vira o botão primário e vem primeiro; "Tentar
  // novamente" (que só repetiria o mesmo erro) fica secundário. Antes as duas
  // eram botões secundários idênticos, e o caminho do login era o menos óbvio
  // justamente na tela em que ele é a única saída.
  const precisaLogin = erroExigeAbrirOpcoes(state.errorCode);
  const rotuloOpcoes = precisaLogin ? "Fazer login na extensão" : "Abrir configurações";
  const botaoOpcoes = `<button type="button" class="${
    precisaLogin ? "mineops-crm-btn-primario" : "mineops-crm-btn-secundario"
  }" data-action="abrir-configuracoes">${rotuloOpcoes}</button>`;
  const botaoRetentar = `<button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${
    state.busy ? "disabled" : ""
  }>Tentar novamente</button>`;

  return `
    <div class="mineops-crm-titulo">${escapeHtml(FEEDBACK.erroConsulta)}</div>
    <div class="mineops-crm-feedback erro">${escapeHtml(state.message)}</div>
    ${
      state.erroAberturaConfiguracoes
        ? `<div class="mineops-crm-aviso">${escapeHtml(state.erroAberturaConfiguracoes)}</div>`
        : ""
    }
    ${
      state.errorDetail
        ? `<details class="mineops-crm-detalhe-tecnico"><summary>Detalhe técnico</summary>${escapeHtml(state.errorDetail)}</details>`
        : ""
    }
    <div class="mineops-crm-acoes">
      ${precisaLogin ? botaoOpcoes + botaoRetentar : botaoRetentar + botaoOpcoes}
    </div>
  `;
}

/** "HH:MM:SS" a partir de um ISO — só para exibição ("última verificação",
 * Seção 8 do pedido); nunca usado para decidir nada. */
function formatarHorario(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString("pt-BR");
  } catch {
    return "—";
  }
}

/** Linha "Critério" + "Última verificação", comum a todo estado de
 * correspondência confirmada ou advisória (Seção 5/8 do pedido). */
function renderMetaCriterio() {
  return `
    <div class="mineops-crm-campo"><span>Critério</span><strong>${escapeHtml(ROTULO_CRITERIO[state.criterio] || state.criterio || "—")}</strong></div>
    <div class="mineops-crm-campo"><span>Última verificação</span><strong>${escapeHtml(formatarHorario(state.verificadoEm))}</strong></div>
  `;
}

/**
 * Feedback discreto da detecção automática de relacionamento — nunca spam
 * visual (uma linha só, nunca um toast por mutação do DOM), nunca aparece
 * enquanto ainda está "aguardando"/"ocioso" (evita ruído em todo perfil
 * fora do universo elegível). Vazio quando não há nada a dizer.
 */
function renderFeedbackRelacionamento() {
  const r = state.relacionamento;
  if (!r || !r.mensagem) return "";
  const classeAviso = r.fase === "indeterminado" ? "mineops-crm-aviso" : "mineops-crm-feedback";
  return `<div class="${classeAviso}">${escapeHtml(r.mensagem)}</div>`;
}

function renderSincronizarPendente() {
  return `
    <div class="mineops-crm-perda-pendente">
      <div class="mineops-crm-label">Sincronizar este LinkedIn com o contato encontrado?</div>
      ${state.sincronizarErro ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">${escapeHtml(state.sincronizarErro)}</div>` : ""}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="sincronizar-confirmar" ${state.busy ? "disabled" : ""}>Confirmar e abrir</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="sincronizar-cancelar" ${state.busy ? "disabled" : ""}>Cancelar</button>
      </div>
    </div>`;
}

/** Botão "Sincronizar LinkedIn" — só aparece quando o contato encontrado
 * ainda não tem linkedin_normalizado preenchido (Seção 9 do pedido). Não
 * repete o botão enquanto a confirmação inline já estiver aberta. */
function renderBotaoSincronizar(contato) {
  if (state.sincronizarPendente) return "";
  if (contato.linkedin_normalizado) return "";
  return `<button type="button" class="mineops-crm-btn-secundario" data-action="sincronizar-linkedin" ${state.busy ? "disabled" : ""}>Sincronizar LinkedIn</button>`;
}

/**
 * Senioridade — mesma lista oficial do CRM (MC_SENIORIDADES, bloco gerado).
 * Valor fora da lista (dado antigo) é preservado como opção extra em vez de
 * virar "—": o CRM também não migra esses valores automaticamente.
 */
function renderSelectSenioridade(id, valor, disabled) {
  const atual = valor || "";
  const conhecido = !atual || MC_SENIORIDADES.indexOf(atual) !== -1;
  const opcoes = MC_SENIORIDADES.map(
    (n) =>
      `<option value="${escapeHtml(n)}" ${n === atual ? "selected" : ""}>${escapeHtml(n)}</option>`,
  ).join("");
  const extra = conhecido
    ? ""
    : `<option value="${escapeHtml(atual)}" selected>${escapeHtml(atual)} (valor antigo)</option>`;
  return `<select id="${id}" class="mineops-crm-select" ${disabled ? "disabled" : ""}>
    <option value="">Não definida</option>${extra}${opcoes}
  </select>`;
}

/**
 * ORIGEM do lead — só leitura. Distingue lead recebido pelo PRM da Minitab de
 * prospecção ativa da EC Projetos, o que muda como o contato é abordado.
 *
 * Deliberadamente NÃO editável pelo painel: a origem é definida na entrada
 * (importação/PRM) e reescrevê-la a partir de uma página do LinkedIn
 * falsificaria a procedência comercial do lead.
 */
function renderOrigemLead(fonte) {
  if (!fonte) return "";
  const prm = fonte === MC_FONTE_PRM_MINITAB;
  return `<div class="mineops-crm-campo">
    <span>Origem</span>
    <strong${prm ? ' title="Lead recebido pelo PRM da Minitab — não é prospecção ativa"' : ""}>${escapeHtml(fonte)}</strong>
  </div>`;
}

/** Um marco da jornada: rótulo + data + de onde a conclusão veio. */
function renderMarco(rotulo, marco) {
  if (!marco || !marco.ocorreu) return "";
  // A ORIGEM aparece sempre. "status" significa que o fato foi deduzido da
  // régua legada, sem data nem responsável — o operador precisa saber que a
  // confiança é menor do que a de um evento registrado.
  const quando = marco.em ? formatarDataCurta(marco.em) : "sem data";
  const origem = marco.origem === "status" ? " · deduzido do status" : "";
  return `<li><strong>${escapeHtml(rotulo)}</strong> <span>${escapeHtml(quando)}${escapeHtml(origem)}</span></li>`;
}

/** "2026-08-05T12:00:00Z" -> "05/08/2026". Nunca converte fuso. */
function formatarDataCurta(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

/**
 * JORNADA COMERCIAL — o que o CRM sabe sobre este contato, além do status.
 *
 * Distingue três estados que nunca podem virar a mesma coisa:
 *   carregando  → ainda buscando as interações;
 *   erro        → a LEITURA falhou; jamais exibir "sem histórico" aqui, seria
 *                 concluir que ninguém falou com o lead;
 *   carregada   → o modelo derivado, com a origem de cada conclusão.
 */
function renderJornada(c) {
  if (state.jornadaErro) {
    return `<div class="mineops-crm-aviso mineops-crm-aviso-erro">
      Não foi possível ler o histórico deste contato: ${escapeHtml(state.jornadaErro)}
      <button type="button" class="mineops-crm-btn-link" data-action="recarregar-jornada">Tentar de novo</button>
    </div>`;
  }
  if (!state.jornada) {
    return `<div class="mineops-crm-jornada mineops-crm-jornada-carregando">Carregando histórico comercial…</div>`;
  }

  const m = state.jornada.modelo;
  const marcos = [
    renderMarco("Convite enviado", m.conexao.convite),
    renderMarco("Conectado", m.conexao.aceite),
    renderMarco("Apresentação enviada", m.apresentacao),
    renderMarco("Follow-up da apresentação", m.followUpApresentacao),
    renderMarco("Portfólio solicitado", m.portfolio.solicitado),
    renderMarco("Portfólio enviado", m.portfolio.enviado),
    renderMarco("Retorno do portfólio", m.portfolio.retorno),
    renderMarco("Abordagem comercial", m.abordagem),
    renderMarco("Follow-up da abordagem", m.followUpAbordagem),
    renderMarco("Respondeu", m.resposta),
  ]
    .filter(Boolean)
    .join("");

  const pendencias = [];
  if (m.portfolio.pendente) pendencias.push("Portfólio solicitado e ainda não enviado");
  if (m.portfolio.aguardandoRetorno) pendencias.push("Portfólio enviado, aguardando retorno");
  if (m.conexao.estado === "sem_aceite_encerrado") {
    pendencias.push(
      `Sem aceite após ${getMaxVerificacoesAceiteExt(c.status)} verificações — fora da cadência`,
    );
  }

  const acoes = state.jornada.acoesSugeridas || [];
  const semInteracoes = (state.jornada.interacoes || []).length === 0;

  // "Situação"/"abordagem" (m.situacao/m.situacaoOrigem/abordagemTexto)
  // removidos nesta tarefa (fechamento da taxonomia canônica, 2026-09-04):
  // traduziam o mesmo status já mostrado nos botões de status (renderBotoesStatus,
  // acima nesta mesma tela) para um vocabulário próprio ("Sem abordagem
  // comercial"/"Em conversa"...), reproduzindo o bug que o CRM web já havia
  // corrigido (ver modeloComercial.ts — chip de `situacaoComercialPorStatus`
  // removido pelo mesmo motivo). O marco "Abordagem comercial" na lista de
  // marcos abaixo já cobre o mesmo fato com evidência real, quando existe.
  return `<div class="mineops-crm-jornada">
    ${m.conexao.verificacoes > 0 ? `<div class="mineops-crm-jornada-verif">Verificações de aceite: ${m.conexao.verificacoes} de ${getMaxVerificacoesAceiteExt(c.status)}</div>` : ""}
    ${marcos ? `<ul class="mineops-crm-jornada-marcos">${marcos}</ul>` : ""}
    ${pendencias.length ? `<div class="mineops-crm-jornada-pendencia">${pendencias.map((t) => escapeHtml(t)).join(" · ")}</div>` : ""}
    ${m.proximaAcao.descricao || m.proximaAcao.prazo ? `<div class="mineops-crm-jornada-proxima">Próxima ação: ${escapeHtml(m.proximaAcao.descricao || "não definida")}${m.proximaAcao.prazo ? ` · até ${escapeHtml(formatarDataCurta(m.proximaAcao.prazo))}` : ""}</div>` : ""}
    ${acoes.length ? `<div class="mineops-crm-jornada-sugestao">Sugestão do CRM: ${escapeHtml(acoes.join(" ou "))}</div>` : ""}
    ${semInteracoes ? `<div class="mineops-crm-jornada-nota">Nenhuma interação registrada — tudo acima vem do status. Registre pelo CRM para o histórico passar a existir.</div>` : ""}
    ${state.jornada.truncada ? `<div class="mineops-crm-jornada-nota">Histórico longo: só as interações mais antigas foram lidas.</div>` : ""}
  </div>`;
}

/**
 * Carrega a jornada do contato já identificado. Sob demanda e uma vez por
 * identificação — nunca em polling, nunca por Realtime (decisão de projeto:
 * o service worker MV3 é encerrado a qualquer momento).
 */
async function carregarJornada() {
  const c = state.contact;
  if (!c || !c.id) return;
  const geracao = requestGeneration;
  state.jornadaErro = null;
  const resp = await enviarMensagem({
    type: "GET_CONTACT_JOURNEY",
    id: c.id,
    status: c.status,
    responsavelId: c.responsavel_id || null,
    proximoFollowup: c.proximo_followup || null,
    verificacoesConvite: c.verificacoes_convite || 0,
    verificacaoConviteEm: c.verificacao_convite_em || null,
  });
  // Resposta de uma identificação anterior nunca sobrescreve a atual.
  if (geracao !== requestGeneration) return;
  if (resp && resp.ok) {
    state.jornada = resp;
  } else {
    state.jornada = null;
    state.jornadaErro = (resp && resp.message) || "erro desconhecido";
  }
  if (state.phase === "found") renderPanel();
}

/**
 * Sinal visual no botão flutuante "CRM" mesmo com o painel FECHADO (achado
 * desta auditoria: a resolução automática por identidade podia funcionar
 * 100% e o usuário não tinha nenhuma forma de perceber isso sem abrir o
 * painel — o botão é texto estático "CRM" sempre igual, em qualquer fase).
 * `data-fase` só controla estilo (panel.css); nunca lógica.
 */
function atualizarBotaoToggle() {
  const botao = widgetRoot && widgetRoot.querySelector("#mineops-crm-toggle");
  if (!botao) return;
  // Best-effort, nunca crítico (mesmo padrão de persistirPanelOpen): um sinal
  // visual a menos nunca pode derrubar renderPanel() inteiro, que faz
  // trabalho bem mais importante logo depois.
  try {
    botao.setAttribute("data-fase", state.phase || "idle");
  } catch (err) {
    logDiag("PANEL", "falha ao atualizar sinal visual do botão (não crítico)", err);
  }
}

// ---------------------------------------------------------------------------
// Botão "Copiar convite" — mensagem PADRÃO de pedido de conexão (nome +
// empresa), acima do botão CRM. A extensão NUNCA monta o texto de novo: usa
// a MESMA regra do CRM, sincronizada em linkedin-utils.js
// (gerarMensagemConexaoPadraoExt — ver bloco MENSAGENS:GENERATED, gerado a
// partir de src/lib/crm/mensagens.ts por `npm run sync:extension-mensagens`).
// Só COPIA para a área de transferência — nunca abre modal, nunca insere
// texto no LinkedIn, nunca envia nada, nunca altera status/interação.
// ---------------------------------------------------------------------------

/**
 * Nome/empresa para a mensagem de convite — prioriza o contato já resolvido
 * no CRM (`state.contact`, com `empresas` embutido pelo próprio select do
 * background — ver CONTATOS_SELECT), e só cai para o texto extraído da
 * página (`state.extracted`, mesmo dado usado pelo formulário de cadastro)
 * quando o perfil ainda não está vinculado a um contato. Nunca lê o DOM
 * diretamente aqui — reaproveita os dois mecanismos já existentes.
 */
function dadosParaMensagemConexao() {
  if (state.contact) {
    return {
      nome: state.contact.nome,
      empresa: (state.contact.empresas && state.contact.empresas.nome) || null,
    };
  }
  if (state.extracted) {
    return { nome: state.extracted.nome, empresa: state.extracted.empresa };
  }
  return null;
}

/** Mesmos dados (cargo/empresa/observações) que `detectarIdiomaContatoExt` usa para sugerir o idioma — país/idioma não existem no contato da extensão (ver CONTATOS_SELECT), então cargo/empresa carregam o peso da detecção (caso real: cargo em inglês sem país preenchido). */
function dadosParaDeteccaoIdiomaConvite() {
  if (state.contact) {
    return {
      empresa: (state.contact.empresas && state.contact.empresas.nome) || null,
      observacoes: state.contact.observacoes || null,
      cargo: state.contact.cargo || null,
    };
  }
  if (state.extracted) {
    return {
      empresa: state.extracted.empresa || null,
      observacoes: null,
      cargo: state.extracted.cargo || null,
    };
  }
  return null;
}

/**
 * Idioma da mensagem de convite — o escolhido manualmente no seletor
 * (`state.idiomaConviteEscolha`) tem prioridade; sem escolha manual, sugere
 * automaticamente via `detectarIdiomaContatoExt` (MESMA regra do CRM, nunca
 * uma segunda heurística). Usuário sempre pode trocar — a extensão nunca
 * decide um idioma "certo" sem opção de troca (3 idiomas oficiais: PT/ES/EN).
 */
function idiomaConviteAtual() {
  if (state.idiomaConviteEscolha) return state.idiomaConviteEscolha;
  const dados = dadosParaDeteccaoIdiomaConvite();
  return dados ? detectarIdiomaContatoExt(dados) : "Português";
}

/**
 * Aplica o override PERSONALIZADO do usuário (editor "Mensagens", Seção 4)
 * quando existir — só quando nome E empresa estão presentes (as variantes
 * "_SEM_EMPRESA"/"_SEM_NOME" continuam sempre o texto oficial de sistema,
 * nunca editáveis por aqui — são um caso estrutural diferente, não coberto
 * pelos 3 botões nomeados no pedido). Sem override, delega inteiramente ao
 * gerador padrão de sempre (`gerarPadrao`, um dos 3 gerarMensagem*Ext) —
 * nunca reimplementa a régua de qual template escolher.
 */
function mensagemComOverride(tipoReservado, dados, idioma, gerarPadrao) {
  const override =
    dados && dados.nome && dados.empresa ? obterModeloOverride(tipoReservado, idioma) : null;
  if (!override) return gerarPadrao(dados, idioma);
  const nome = primeiroNomeExt(dados.nome);
  if (!nome) return null; // mesma defesa do gerador padrão — nunca copia texto quebrado
  return interpolarTemplateSimplesExt(override, { NOME: nome, EMPRESA: dados.empresa.trim() });
}

/** Mensagem pronta para o perfil e idioma atuais, ou `null` se nem o nome puder ser determinado com segurança (nunca copia texto quebrado). */
function mensagemConexaoAtual() {
  const dados = dadosParaMensagemConexao();
  if (!dados) return null;
  return mensagemComOverride(
    "conexao_padrao",
    dados,
    idiomaConviteAtual(),
    gerarMensagemConexaoPadraoExt,
  );
}

/** Troca manual de idioma (seletor) — nunca recalcula/substitui nome ou empresa, só qual dos 3 templates já prontos usar na próxima cópia. */
function onConviteIdiomaChange(evento) {
  state.idiomaConviteEscolha = evento.target.value || null;
}

let timeoutFeedbackCopiarConvite = null;
const TEXTO_BOTAO_COPIAR_CONVITE = "Copiar convite";

/** Mostra feedback breve ("Copiado ✓"/erro) e volta ao rótulo normal — nunca deixa dois timeouts concorrentes (troca de perfil rápida, cliques repetidos). */
function mostrarFeedbackCopiarConvite(botao, texto) {
  if (timeoutFeedbackCopiarConvite) clearTimeout(timeoutFeedbackCopiarConvite);
  botao.textContent = texto;
  botao.disabled = true;
  timeoutFeedbackCopiarConvite = setTimeout(() => {
    botao.textContent = TEXTO_BOTAO_COPIAR_CONVITE;
    botao.disabled = false;
    timeoutFeedbackCopiarConvite = null;
  }, 1500);
}

/**
 * Único efeito do clique: copiar. Nunca abre o modal de conexão do LinkedIn,
 * nunca insere texto na página, nunca envia convite/mensagem, nunca altera
 * status do contato nem registra interação — recalcula a mensagem NA HORA a
 * partir do `state` atual (nunca um valor cacheado de uma renderização
 * anterior, que poderia já pertencer a outro perfil ou idioma).
 */
async function onCopiarConviteClick() {
  const botao = widgetRoot && widgetRoot.querySelector("#mineops-crm-copiar-convite");
  if (!botao || botao.disabled) return;
  const mensagem = mensagemConexaoAtual();
  if (!mensagem) return; // defensivo — o botão não deveria estar visível/habilitado neste caso
  try {
    await navigator.clipboard.writeText(mensagem);
    mostrarFeedbackCopiarConvite(botao, "Copiado ✓");
  } catch (err) {
    logDiag("PANEL", "falha ao copiar mensagem de convite (clipboard indisponível/negado)", err);
    mostrarFeedbackCopiarConvite(botao, "Erro ao copiar");
  }
}

/**
 * Visibilidade da linha (seletor de idioma + botão) — some quando: o painel
 * CRM está aberto (evita sobrepor o painel, que ocupa a mesma área acima do
 * botão CRM), ou quando não há dado suficiente para uma mensagem válida
 * (nunca mostra o botão só para o clique falhar depois). Recalculado a cada
 * renderPanel() — troca de perfil (SPA) e resolução automática do contato
 * atualizam isto sozinhas. O `<select>` só é realinhado ao idioma sugerido
 * enquanto o usuário não tiver escolhido manualmente (nunca sobrescreve uma
 * escolha manual já feita para o MESMO perfil).
 */
function atualizarBotaoCopiarConvite() {
  const linha = widgetRoot && widgetRoot.querySelector("#mineops-crm-convite-linha");
  if (!linha) return;
  if (state.panelOpen) {
    linha.hidden = true;
    return;
  }
  const mensagemDisponivel = Boolean(mensagemConexaoAtual());
  linha.hidden = !mensagemDisponivel;
  if (mensagemDisponivel && state.idiomaConviteEscolha === null) {
    const select = widgetRoot.querySelector("#mineops-crm-convite-idioma");
    if (select) select.value = idiomaConviteAtual();
  }
}

// ---------------------------------------------------------------------------
// Botão "Copiar abordagem" — mensagem de ABORDAGEM pós-aceite (nome + empresa,
// modelo de nutrição), acima do botão "Copiar convite" (2026-08-20, a pedido
// explícito do usuário). MESMO modelo do botão de convite: mesma extração de
// dados (dadosParaMensagemConexao/dadosParaDeteccaoIdiomaConvite — nunca uma
// segunda leitura divergente do contato/extração atual), seletor de idioma
// PRÓPRIO (independente de idiomaConviteEscolha — o usuário pode ajustar um
// sem afetar o outro), mesma regra sincronizada com o CRM
// (gerarMensagemPrimeiroContatoExt, bloco MENSAGENS:GENERATED). Só COPIA —
// nunca abre modal, nunca insere texto no LinkedIn, nunca altera status.
// ---------------------------------------------------------------------------

/** Idioma da mensagem de abordagem — mesma prioridade de idiomaConviteAtual, mas com escolha manual PRÓPRIA (idiomaAbordagemEscolha). */
function idiomaAbordagemAtual() {
  if (state.idiomaAbordagemEscolha) return state.idiomaAbordagemEscolha;
  const dados = dadosParaDeteccaoIdiomaConvite();
  return dados ? detectarIdiomaContatoExt(dados) : "Português";
}

/** Mensagem de abordagem pronta para o perfil e idioma atuais, ou `null` se nem o nome puder ser determinado com segurança. */
function mensagemAbordagemAtual() {
  const dados = dadosParaMensagemConexao();
  if (!dados) return null;
  return mensagemComOverride(
    "primeiro_contato",
    dados,
    idiomaAbordagemAtual(),
    gerarMensagemPrimeiroContatoExt,
  );
}

/** Troca manual de idioma (seletor) — nunca recalcula/substitui nome ou empresa, só qual dos 3 templates já prontos usar na próxima cópia. */
function onAbordagemIdiomaChange(evento) {
  state.idiomaAbordagemEscolha = evento.target.value || null;
}

let timeoutFeedbackCopiarAbordagem = null;
const TEXTO_BOTAO_COPIAR_ABORDAGEM = "Copiar abordagem";

/** Mostra feedback breve ("Copiado ✓"/erro) e volta ao rótulo normal — nunca deixa dois timeouts concorrentes. */
function mostrarFeedbackCopiarAbordagem(botao, texto) {
  if (timeoutFeedbackCopiarAbordagem) clearTimeout(timeoutFeedbackCopiarAbordagem);
  botao.textContent = texto;
  botao.disabled = true;
  timeoutFeedbackCopiarAbordagem = setTimeout(() => {
    botao.textContent = TEXTO_BOTAO_COPIAR_ABORDAGEM;
    botao.disabled = false;
    timeoutFeedbackCopiarAbordagem = null;
  }, 1500);
}

/** Único efeito do clique: copiar. Nunca abre modal, nunca insere texto na página, nunca altera status/interação — recalcula a mensagem NA HORA a partir do `state` atual. */
async function onCopiarAbordagemClick() {
  const botao = widgetRoot && widgetRoot.querySelector("#mineops-crm-copiar-abordagem");
  if (!botao || botao.disabled) return;
  const mensagem = mensagemAbordagemAtual();
  if (!mensagem) return; // defensivo — o botão não deveria estar visível/habilitado neste caso
  try {
    await navigator.clipboard.writeText(mensagem);
    mostrarFeedbackCopiarAbordagem(botao, "Copiado ✓");
  } catch (err) {
    logDiag("PANEL", "falha ao copiar mensagem de abordagem (clipboard indisponível/negado)", err);
    mostrarFeedbackCopiarAbordagem(botao, "Erro ao copiar");
  }
}

/** Mesma regra de visibilidade de atualizarBotaoCopiarConvite (some com o painel aberto ou sem dado suficiente para a mensagem). */
function atualizarBotaoCopiarAbordagem() {
  const linha = widgetRoot && widgetRoot.querySelector("#mineops-crm-abordagem-linha");
  if (!linha) return;
  if (state.panelOpen) {
    linha.hidden = true;
    return;
  }
  const mensagemDisponivel = Boolean(mensagemAbordagemAtual());
  linha.hidden = !mensagemDisponivel;
  if (mensagemDisponivel && state.idiomaAbordagemEscolha === null) {
    const select = widgetRoot.querySelector("#mineops-crm-abordagem-idioma");
    if (select) select.value = idiomaAbordagemAtual();
  }
}

// ---------------------------------------------------------------------------
// Botão "Copiar Convite Reunião" — pedido direto de reunião para apresentar o
// SIMUL8, nome + empresa interpolados (2026-08-24, a pedido explícito do
// usuário — passou a citar nome/empresa do contato, igual ao botão "Copiar
// abordagem"). MESMA regra sincronizada com o CRM (gerarMensagemConviteReuniaoExt),
// MESMA extração de dados (dadosParaMensagemConexao — nunca uma segunda
// leitura divergente do contato/extração atual). `null` quando nem o nome
// pode ser determinado com segurança — quem chama decide o estado (ver
// atualizarBotaoCopiarConviteReuniao), nunca copia mensagem quebrada.
// ---------------------------------------------------------------------------

function idiomaConviteReuniaoAtual() {
  if (state.idiomaConviteReuniaoEscolha) return state.idiomaConviteReuniaoEscolha;
  const dados = dadosParaDeteccaoIdiomaConvite();
  return dados ? detectarIdiomaContatoExt(dados) : "Português";
}

function mensagemConviteReuniaoAtual() {
  const dados = dadosParaMensagemConexao();
  if (!dados) return null;
  return mensagemComOverride(
    "convite_reuniao",
    dados,
    idiomaConviteReuniaoAtual(),
    gerarMensagemConviteReuniaoExt,
  );
}

function onConviteReuniaoIdiomaChange(evento) {
  state.idiomaConviteReuniaoEscolha = evento.target.value || null;
}

let timeoutFeedbackCopiarConviteReuniao = null;
const TEXTO_BOTAO_COPIAR_CONVITE_REUNIAO = "Copiar Convite Reunião";

function mostrarFeedbackCopiarConviteReuniao(botao, texto) {
  if (timeoutFeedbackCopiarConviteReuniao) clearTimeout(timeoutFeedbackCopiarConviteReuniao);
  botao.textContent = texto;
  botao.disabled = true;
  timeoutFeedbackCopiarConviteReuniao = setTimeout(() => {
    botao.textContent = TEXTO_BOTAO_COPIAR_CONVITE_REUNIAO;
    botao.disabled = false;
    timeoutFeedbackCopiarConviteReuniao = null;
  }, 1500);
}

async function onCopiarConviteReuniaoClick() {
  const botao = widgetRoot && widgetRoot.querySelector("#mineops-crm-copiar-convite-reuniao");
  if (!botao || botao.disabled) return;
  const mensagem = mensagemConviteReuniaoAtual();
  if (!mensagem) return; // defensivo — o botão não deveria estar visível/habilitado neste caso
  try {
    await navigator.clipboard.writeText(mensagem);
    mostrarFeedbackCopiarConviteReuniao(botao, "Copiado ✓");
  } catch (err) {
    logDiag("PANEL", "falha ao copiar convite de reunião (clipboard indisponível/negado)", err);
    mostrarFeedbackCopiarConviteReuniao(botao, "Erro ao copiar");
  }
}

/** Some quando o painel CRM está aberto, ou quando não há dado suficiente para uma mensagem válida (nunca mostra o botão só para o clique falhar depois) — mesma regra de atualizarBotaoCopiarConvite/atualizarBotaoCopiarAbordagem. */
function atualizarBotaoCopiarConviteReuniao() {
  const linha = widgetRoot && widgetRoot.querySelector("#mineops-crm-convite-reuniao-linha");
  if (!linha) return;
  if (state.panelOpen) {
    linha.hidden = true;
    return;
  }
  const mensagemDisponivel = Boolean(mensagemConviteReuniaoAtual());
  linha.hidden = !mensagemDisponivel;
  if (mensagemDisponivel && state.idiomaConviteReuniaoEscolha === null) {
    const select = widgetRoot.querySelector("#mineops-crm-convite-reuniao-idioma");
    if (select) select.value = idiomaConviteReuniaoAtual();
  }
}

/**
 * Rótulo do botão "reagendar" do painel — null quando o botão não deve
 * aparecer. "Conectado" (rótulo "Ainda sem primeira mensagem — reagendar +N
 * dias") nunca aparece no painel da extensão, a pedido explícito do usuário
 * (2026-08-21): o CRM continua exibindo esse mesmo rótulo normalmente
 * (getRotuloReagendarCadencia, em linkedin-utils.js, inalterado) — só a
 * extensão suprime esse botão específico.
 */
function calcularRotuloReagendar(status, podeVerificarAceite, emCategoriaEspecial) {
  if (podeVerificarAceite || emCategoriaEspecial || status === "Conectado") return null;
  return getRotuloReagendarCadencia(status);
}

// ---------------------------------------------------------------------------
// Editor "Mensagens" — personalização dos 3 templates direto no painel
// (Seção 4 do pedido). Fonte de verdade: `modelos_mensagem` no Supabase
// (mesma tabela de `/modelos` no CRM web — nenhuma segunda fonte). Sem
// override salvo, o botão continua usando o texto oficial (MSG_TEMPLATE_*,
// bloco MENSAGENS:GENERATED, gerado a partir de src/lib/crm/mensagens.ts).
// Motor de interpolação reaproveitado (interpolarTemplateSimplesExt,
// primeiroNomeExt) — nenhuma sintaxe de placeholder nova.
// ---------------------------------------------------------------------------

const MODELOS_MENSAGEM_TIPOS = [
  { tipo: "conexao_padrao", rotulo: "Convite de conexão", botao: "Copiar convite" },
  { tipo: "primeiro_contato", rotulo: "Abordagem (pós-aceite)", botao: "Copiar abordagem" },
  { tipo: "convite_reuniao", rotulo: "Convite de reunião", botao: "Copiar Convite Reunião" },
];
const MODELOS_MENSAGEM_PLACEHOLDERS = ["{NOME}", "{EMPRESA}"];

function textoPadraoModeloMensagem(tipo, idioma) {
  const tabela = {
    conexao_padrao: MSG_TEMPLATE_CONEXAO_PADRAO,
    primeiro_contato: MSG_TEMPLATE_PRIMEIRO_CONTATO,
    convite_reuniao: MSG_TEMPLATE_CONVITE_REUNIAO,
  }[tipo];
  return (tabela && tabela[idioma]) || "";
}

/** Override salvo pelo usuário para (tipo, idioma), ou null se ainda usa o padrão. */
function obterModeloOverride(tipo, idioma) {
  return state.modelosMensagem.overrides[`${tipo}:${idioma}`] || null;
}

/** Texto que os botões "Copiar X" realmente usam hoje — override quando existir, senão o padrão oficial. */
function textoEfetivoModeloMensagem(tipo, idioma) {
  return obterModeloOverride(tipo, idioma) || textoPadraoModeloMensagem(tipo, idioma);
}

/** Busca os overrides salvos 1x por carregamento do content script (mesmo padrão de garantirEmpresasCarregadas/garantirResponsaveisCarregados). */
async function garantirModelosMensagemCarregados() {
  if (state.modelosMensagem.carregado) return;
  const resp = await enviarMensagem({ type: "GET_MODELOS_MENSAGEM_OVERRIDES" });
  if (!resp.ok) {
    state.modelosMensagem.erro = mensagemDeErro(resp);
    renderPanel();
    return;
  }
  const overrides = {};
  for (const m of resp.modelos || []) overrides[`${m.tipo}:${m.idioma}`] = m.texto;
  state.modelosMensagem.overrides = overrides;
  state.modelosMensagem.carregado = true;
  state.modelosMensagem.erro = null;
  carregarRascunhoDaSelecaoAtual();
  renderPanel();
}

/** Recarrega o textarea a partir do texto EFETIVO atual (override ou padrão) — descarta qualquer edição não salva do template anterior. */
function carregarRascunhoDaSelecaoAtual() {
  const { tipoSelecionado, idiomaSelecionado } = state.modelosMensagem;
  state.modelosMensagem.rascunho = textoEfetivoModeloMensagem(tipoSelecionado, idiomaSelecionado);
  state.modelosMensagem.rascunhoSujo = false;
}

function onAbrirEditorMensagens() {
  state.modelosMensagem.aberto = true;
  state.modelosMensagem.erro = null;
  carregarRascunhoDaSelecaoAtual();
  renderPanel();
  garantirModelosMensagemCarregados();
}

function onFecharEditorMensagens() {
  state.modelosMensagem.aberto = false;
  renderPanel();
}

/** Dados do perfil atual para o preview — mesma extração dos botões de copiar, nunca uma segunda leitura. Preview NUNCA copia/envia nada, só mostra. */
function dadosParaPreviewMensagem() {
  return dadosParaMensagemConexao(); // { nome, empresa } | null — mesma fonte dos botões reais
}

function previewModeloMensagem(texto) {
  const dados = dadosParaPreviewMensagem();
  if (!dados) return "Abra um perfil do LinkedIn para ver o preview com nome/empresa reais.";
  const nome = primeiroNomeExt(dados.nome);
  if (!nome) return "Nome do perfil não determinado — preview indisponível.";
  return interpolarTemplateSimplesExt(texto, { NOME: nome, EMPRESA: (dados.empresa || "").trim() });
}

/** Atualiza só o texto do preview, sem re-renderizar o painel (evita perder o foco/cursor do textarea a cada tecla — mesmo motivo de atualizarIndicadorObservacoes). */
function atualizarPreviewModeloMensagem() {
  const el = widgetRoot && widgetRoot.querySelector("#mineops-crm-mensagens-preview-texto");
  if (el) el.textContent = previewModeloMensagem(state.modelosMensagem.rascunho);
}

async function salvarModeloMensagemAtual() {
  const { tipoSelecionado, idiomaSelecionado, rascunho, salvando } = state.modelosMensagem;
  if (salvando) return;
  const texto = rascunho.trim();
  if (!texto) {
    state.modelosMensagem.erro = "O texto não pode ficar vazio.";
    renderPanel();
    return;
  }
  state.modelosMensagem.salvando = true;
  state.modelosMensagem.erro = null;
  renderPanel();
  const resp = await enviarMensagem({
    type: "SAVE_MODELO_MENSAGEM_OVERRIDE",
    tipo: tipoSelecionado,
    idioma: idiomaSelecionado,
    texto,
  });
  state.modelosMensagem.salvando = false;
  if (!resp.ok) {
    // Erro de salvamento preserva a edição em `rascunho` — nunca perde o que
    // o usuário digitou, nunca reverte silenciosamente para o texto antigo.
    state.modelosMensagem.erro = mensagemDeErro(resp);
    renderPanel();
    return;
  }
  state.modelosMensagem.overrides[`${tipoSelecionado}:${idiomaSelecionado}`] = texto;
  state.modelosMensagem.rascunhoSujo = false;
  renderPanel();
}

function cancelarEdicaoModeloMensagemAtual() {
  carregarRascunhoDaSelecaoAtual();
  state.modelosMensagem.erro = null;
  renderPanel();
}

async function restaurarModeloMensagemPadrao() {
  const { tipoSelecionado, idiomaSelecionado, salvando } = state.modelosMensagem;
  if (salvando) return;
  if (!obterModeloOverride(tipoSelecionado, idiomaSelecionado)) {
    // Já é o padrão — nada a apagar no Supabase, só garante o textarea limpo.
    carregarRascunhoDaSelecaoAtual();
    renderPanel();
    return;
  }
  state.modelosMensagem.salvando = true;
  state.modelosMensagem.erro = null;
  renderPanel();
  const resp = await enviarMensagem({
    type: "RESTORE_MODELO_MENSAGEM_PADRAO",
    tipo: tipoSelecionado,
    idioma: idiomaSelecionado,
  });
  state.modelosMensagem.salvando = false;
  if (!resp.ok) {
    state.modelosMensagem.erro = mensagemDeErro(resp);
    renderPanel();
    return;
  }
  delete state.modelosMensagem.overrides[`${tipoSelecionado}:${idiomaSelecionado}`];
  carregarRascunhoDaSelecaoAtual();
  renderPanel();
}

/** Insere um placeholder na posição do cursor do textarea (nunca substitui o texto inteiro) — chips clicáveis, sem exigir digitar `{NOME}`/`{EMPRESA}` de cabeça. */
function inserirPlaceholderModeloMensagem(placeholder) {
  const textarea = widgetRoot && widgetRoot.querySelector("#mineops-crm-mensagens-texto");
  if (!textarea) return;
  const inicio = textarea.selectionStart ?? textarea.value.length;
  const fim = textarea.selectionEnd ?? textarea.value.length;
  const novoValor = textarea.value.slice(0, inicio) + placeholder + textarea.value.slice(fim);
  textarea.value = novoValor;
  state.modelosMensagem.rascunho = novoValor;
  state.modelosMensagem.rascunhoSujo = true;
  const novaPosicao = inicio + placeholder.length;
  textarea.focus();
  textarea.setSelectionRange(novaPosicao, novaPosicao);
  atualizarPreviewModeloMensagem();
  const salvar = widgetRoot.querySelector('[data-action="mensagens-salvar"]');
  const cancelar = widgetRoot.querySelector('[data-action="mensagens-cancelar"]');
  if (salvar) salvar.disabled = !novoValor.trim();
  if (cancelar) cancelar.disabled = false;
}

function renderEditorModelosMensagem() {
  const { tipoSelecionado, idiomaSelecionado, rascunho, rascunhoSujo, salvando, erro } =
    state.modelosMensagem;
  const infoTipo =
    MODELOS_MENSAGEM_TIPOS.find((t) => t.tipo === tipoSelecionado) || MODELOS_MENSAGEM_TIPOS[0];
  const temOverride = Boolean(obterModeloOverride(tipoSelecionado, idiomaSelecionado));
  const opcoesTipo = MODELOS_MENSAGEM_TIPOS.map(
    (t) =>
      `<option value="${t.tipo}" ${t.tipo === tipoSelecionado ? "selected" : ""}>${escapeHtml(t.rotulo)}</option>`,
  ).join("");
  const opcoesIdioma = MSG_IDIOMAS.map(
    (i) =>
      `<option value="${escapeHtml(i)}" ${i === idiomaSelecionado ? "selected" : ""}>${escapeHtml(i)}</option>`,
  ).join("");
  const chipsHtml = MODELOS_MENSAGEM_PLACEHOLDERS.map(
    (p) =>
      `<button type="button" class="mineops-crm-btn-secundario" data-action="mensagens-inserir-placeholder" data-placeholder="${escapeHtml(p)}" ${salvando ? "disabled" : ""}>${escapeHtml(p)}</button>`,
  ).join(" ");
  return `
    <div class="mineops-crm-titulo">Mensagens — editar textos dos botões</div>
    <p class="mineops-crm-feedback" style="margin:0 0 8px">
      Editando o texto usado pelo botão "<strong>${escapeHtml(infoTipo.botao)}</strong>". A alteração vale
      só para a extensão (usa a mesma tabela do CRM, "/modelos") e tem efeito imediato no próximo clique
      em "${escapeHtml(infoTipo.botao)}" — sem precisar recarregar a página.
    </p>
    ${erro ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">${escapeHtml(erro)}</div>` : ""}
    <label class="mineops-crm-label">Modelo</label>
    <select id="mineops-crm-mensagens-tipo" class="mineops-crm-select" ${salvando ? "disabled" : ""}>${opcoesTipo}</select>
    <label class="mineops-crm-label">Idioma</label>
    <select id="mineops-crm-mensagens-idioma" class="mineops-crm-select" ${salvando ? "disabled" : ""}>${opcoesIdioma}</select>
    <div class="mineops-crm-campo"><span>Estado</span><strong>${temOverride ? "Personalizado" : "Padrão oficial"}</strong></div>
    <label class="mineops-crm-label">Texto</label>
    <textarea id="mineops-crm-mensagens-texto" class="mineops-crm-textarea" ${salvando ? "disabled" : ""}>${escapeHtml(rascunho)}</textarea>
    <div class="mineops-crm-campo" style="margin:4px 0"><span>Inserir placeholder</span></div>
    ${chipsHtml}
    <label class="mineops-crm-label" style="margin-top:8px">Preview (perfil atual — nunca copia nem altera o CRM)</label>
    <div id="mineops-crm-mensagens-preview-texto" class="mineops-crm-feedback">${escapeHtml(previewModeloMensagem(rascunho))}</div>
    <div class="mineops-crm-acoes">
      <button type="button" class="mineops-crm-btn-primario" data-action="mensagens-salvar" ${salvando || !rascunhoSujo ? "disabled" : ""}>${salvando ? "Salvando…" : "Salvar"}</button>
      <button type="button" class="mineops-crm-btn-secundario" data-action="mensagens-cancelar" ${salvando || !rascunhoSujo ? "disabled" : ""}>Cancelar</button>
      <button type="button" class="mineops-crm-btn-secundario" data-action="mensagens-restaurar" ${salvando || !temOverride ? "disabled" : ""}>Restaurar padrão</button>
    </div>
    <div class="mineops-crm-acoes">
      <button type="button" class="mineops-crm-btn-secundario" data-action="mensagens-fechar">&larr; Voltar</button>
    </div>
  `;
}

function renderPanel() {
  atualizarDiagnostico();
  atualizarBotaoToggle();
  atualizarBotaoCopiarAbordagem();
  atualizarBotaoCopiarConviteReuniao();
  atualizarBotaoCopiarConvite();
  const corpo = widgetRoot && widgetRoot.querySelector("#mineops-crm-panel-body");
  if (!corpo) return;

  // Editor de Mensagens tem prioridade sobre qualquer fase do contato — é uma
  // configuração da CONTA, não do perfil aberto (Seção 4 do pedido: "área
  // compacta... não ocupar permanentemente a sidebar" — some assim que
  // "Voltar" é clicado, volta a mostrar a fase normal do painel).
  if (state.modelosMensagem.aberto) {
    corpo.innerHTML = renderEditorModelosMensagem();
    return;
  }

  if (state.phase === "loading") {
    corpo.innerHTML = `<div class="mineops-crm-loading">${escapeHtml(FEEDBACK.consultando)}</div>`;
    return;
  }

  if (state.phase === "error") {
    corpo.innerHTML = renderErro();
    return;
  }

  const bannerDesatualizadoHtml = state.verificacaoDesatualizada
    ? `<div class="mineops-crm-feedback">${escapeHtml(FEEDBACK.verificacaoDesatualizada)}</div>`
    : "";
  const msgHtml =
    bannerDesatualizadoHtml +
    (state.message ? `<div class="mineops-crm-feedback">${escapeHtml(state.message)}</div>` : "");

  if (state.phase === "not_found" || state.phase === "possible_match") {
    const extraido = state.extracted || {};
    const nomeValido = Boolean(extraido.nome && extraido.nome.trim());
    const avisoPossibleMatchHtml =
      state.phase === "possible_match" && state.contact
        ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">
            Possível contato já cadastrado sem LinkedIn: <strong>${escapeHtml(state.contact.nome)}</strong>${state.contact.cargo ? ` — ${escapeHtml(state.contact.cargo)}` : ""}.
            Verifique manualmente no CRM antes de cadastrar um novo (evita duplicidade).
            ${renderLinkAbrirNoCrm(state.contact.id)}
          </div>`
        : "";
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato não encontrado no CRM</div>
      ${avisoPossibleMatchHtml}
      <label class="mineops-crm-label">Nome</label>
      <input type="text" id="mineops-crm-nome-novo" class="mineops-crm-select" value="${escapeHtml(extraido.nome)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Cargo</label>
      <input type="text" id="mineops-crm-cargo-novo" class="mineops-crm-select" value="${escapeHtml(extraido.cargo)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Área (sugerida a partir do cargo)</label>
      ${renderSelectArea("mineops-crm-area-novo", state.areaEscolha, state.busy)}
      <div class="mineops-crm-campo"><span>LinkedIn</span><strong>${escapeHtml(extraido.linkedinUrl) || "—"}</strong></div>
      <label class="mineops-crm-label">Empresa</label>
      ${renderSelectEmpresa("mineops-crm-empresa-select", state.empresaEscolha, extraido.empresa, state.busy)}
      <label class="mineops-crm-label">Responsável</label>
      ${renderSelectResponsavel("mineops-crm-responsavel-select-novo", state.responsavelEscolha, state.busy)}
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select-novo", state.prioridadeEscolha, state.busy)}
      <label class="mineops-crm-label">Próximo follow-up</label>
      <input type="date" id="mineops-crm-followup-novo" class="mineops-crm-select" value="${escapeHtml(state.followupEscolha)}" ${state.busy ? "disabled" : ""} />
      <div class="mineops-crm-campo"><span>Status inicial</span><strong>Não abordado</strong></div>
      <label class="mineops-crm-label">Observações</label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes-novo", valor: state.observacoesNovoContato, disabled: state.busy })}
      <div id="mineops-crm-aviso-nome" class="mineops-crm-aviso mineops-crm-aviso-erro" ${nomeValido ? "hidden" : ""}>Nome não encontrado automaticamente — preencha manualmente para cadastrar.</div>
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="cadastrar" ${state.busy || !nomeValido ? "disabled" : ""}>Cadastrar no CRM</button>
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Atualizar verificação</button>
      </div>
    `;
    return;
  }

  if (state.phase === "ambiguous") {
    const itens = state.ambiguousContacts
      .map(
        (c) => `
      <div class="mineops-crm-campo">
        <span>${escapeHtml(c.nome)} — ${escapeHtml(c.cargo) || "—"}</span>
      </div>
      ${renderLinkAbrirNoCrm(c.id)}
    `,
      )
      .join("");
    const motivo = state.conflitos[0];
    const explicacao =
      motivo === "NOME_EMPRESA_AMBIGUO"
        ? "Existem 2 ou mais contatos com o mesmo nome nesta empresa, sem LinkedIn registrado."
        : motivo === "NOME_AMBIGUO"
          ? "Existem 2 ou mais contatos com este nome, sem LinkedIn registrado e sem empresa clara para desambiguar."
          : "Este LinkedIn corresponde a mais de um contato cadastrado no CRM.";
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Mais de um contato possível</div>
      <div class="mineops-crm-aviso mineops-crm-aviso-erro">
        ${explicacao}
        Nenhuma edição é permitida por aqui — abra cada registro no CRM e
        resolva a duplicidade manualmente antes de continuar.
      </div>
      ${itens}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Atualizar verificação</button>
      </div>
    `;
    return;
  }

  if (state.phase === "found_by_name_company" && state.contact) {
    const c = state.contact;
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato localizado por nome e empresa</div>
      <div class="mineops-crm-aviso">
        Nenhum LinkedIn cadastrado para este contato ainda — localizado por nome
        e empresa, não por LinkedIn. Confirme que é a mesma pessoa antes de
        sincronizar ou editar.
      </div>
      <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(c.nome)}</strong></div>
      <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(c.cargo) || "—"}</strong></div>
      ${renderMetaCriterio()}
      ${state.sincronizarPendente ? renderSincronizarPendente() : ""}
      <div class="mineops-crm-acoes">
        ${renderBotaoSincronizar(c)}
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Atualizar verificação</button>
        ${renderLinkAbrirNoCrm(c.id)}
      </div>
    `;
    return;
  }

  if (state.phase === "found" && state.contact) {
    const c = state.contact;
    // Ação explícita "ainda sem retorno" (conta verificação — nunca o
    // reagendamento simples abaixo), mesma régua/mesma etapa que o CRM
    // reconhece automaticamente a partir de status + verificacoes_convite
    // (nunca escolhida manualmente pelo usuário nem inferida por texto de
    // botão) — espelho de AtividadesJanelaFixaView.tsx: as duas ações nunca
    // aparecem juntas. Uma vez em "Verificações sem aceite"
    // (estaNaCategoriaEspecialVerificacaoExt), nenhum botão de verificação/
    // reagendamento pendente aparece — a cadência normal já encerrou.
    //
    // GATE DE DATA (auditoria de 2026-09-03 — bug real corrigido aqui): este
    // botão só pode aparecer quando verificacaoAceiteDevida(c) é true, ou
    // seja, quando o `proximo_followup` já chegou (hoje ou vencido) — nunca
    // por status+teto isolados. Antes desta correção o botão aparecia assim
    // que o status entrava na família elegível, permitindo consumir uma
    // etapa da cadência antes da data (cliques cedo/repetidos "adiantavam" a
    // régua 2+7/7+7). Mesma régua exata do CRM (AtividadesJanelaFixaView.tsx)
    // e do caminho automático (verificacaoAceiteDevidaExt) — nunca uma
    // terceira comparação de data divergente.
    const emCategoriaEspecial = estaNaCategoriaEspecialVerificacaoExt(
      c.verificacoes_convite || 0,
      c.status,
    );
    const podeVerificarAceite = verificacaoAceiteDevida(c) && !emCategoriaEspecial;
    const rotuloVerificacaoAceite = podeVerificarAceite
      ? getRotuloVerificacaoAceiteComPrazoExt(c.status, c.verificacoes_convite || 0)
      : null;
    const rotuloReagendar = calcularRotuloReagendar(
      c.status,
      podeVerificarAceite,
      emCategoriaEspecial,
    );
    corpo.innerHTML = `
      ${msgHtml}
      <div class="mineops-crm-titulo">Contato já cadastrado</div>
      <div class="mineops-crm-campo"><span>Nome</span><strong>${escapeHtml(c.nome)}</strong></div>
      <div class="mineops-crm-campo"><span>Cargo</span><strong>${escapeHtml(c.cargo) || "—"}</strong></div>
      ${renderMetaCriterio()}
      ${renderFeedbackRelacionamento()}
      ${renderJornada(c)}
      <label class="mineops-crm-label">Área</label>
      ${renderSelectArea("mineops-crm-area-editar", isAreaOficial(c.area) ? c.area : sugerirAreaPorCargo(c.cargo), state.busy)}
      <label class="mineops-crm-label">Senioridade</label>
      ${renderSelectSenioridade("mineops-crm-senioridade-editar", c.senioridade, state.busy)}
      ${renderOrigemLead(c.fonte)}
      <label class="mineops-crm-label">Empresa</label>
      ${renderSelectEmpresa("mineops-crm-empresa-select-editar", c.empresa_id || "", null, state.busy)}
      <label class="mineops-crm-label">Responsável</label>
      ${renderSelectResponsavel("mineops-crm-responsavel-select", c.responsavel_id || "", state.busy)}
      <label class="mineops-crm-label">Próximo follow-up</label>
      <input type="date" id="mineops-crm-followup-editar" class="mineops-crm-select" value="${escapeHtml(c.proximo_followup)}" ${state.busy ? "disabled" : ""} />
      <label class="mineops-crm-label">Prioridade</label>
      ${renderSelectPrioridade("mineops-crm-prioridade-select", c.prioridade, state.busy)}
      <label class="mineops-crm-label">Status</label>
      <div class="mineops-crm-status-lista">${renderBotoesStatus(c.status)}</div>
      ${state.perdaPendente ? renderMotivoPerdaPendente() : ""}
      <label class="mineops-crm-label">
        Observações
        <span id="mineops-crm-obs-estado" class="mineops-crm-obs-estado">${escapeHtml(rotuloEstadoObservacoes(state.observacoesEstado))}</span>
      </label>
      ${renderTextareaObservacoes({ id: "mineops-crm-observacoes", valor: valorObservacoesAtual(c), disabled: state.busy })}
      ${state.observacoesEstado === "erro" && state.observacoesErro ? `<div class="mineops-crm-aviso mineops-crm-aviso-erro">${escapeHtml(state.observacoesErro)}</div>` : ""}
      ${state.sincronizarPendente ? renderSincronizarPendente() : ""}
      <div class="mineops-crm-acoes">
        <button type="button" class="mineops-crm-btn-primario" data-action="salvar-observacoes" ${state.busy ? "disabled" : ""}>Salvar</button>
        ${rotuloVerificacaoAceite ? `<button type="button" class="mineops-crm-btn-secundario" data-action="verificar-aceite" ${state.busy ? "disabled" : ""}>${escapeHtml(rotuloVerificacaoAceite)}</button>` : ""}
        ${rotuloReagendar ? `<button type="button" class="mineops-crm-btn-secundario" data-action="reagendar" ${state.busy ? "disabled" : ""}>${escapeHtml(rotuloReagendar)}</button>` : ""}
        ${renderBotaoSincronizar(c)}
        <button type="button" class="mineops-crm-btn-secundario" data-action="consultar-novamente" ${state.busy ? "disabled" : ""}>Atualizar verificação</button>
        ${renderLinkAbrirNoCrm(c.id)}
      </div>
    `;
    return;
  }

  corpo.innerHTML = `${msgHtml}<div class="mineops-crm-loading">Abra o painel para consultar este perfil.</div>`;
}

// ---------------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------------
/**
 * Aplica um contato ENCONTRADO por LinkedIn (Níveis 1/2 — exact_linkedin,
 * linkedin_original_match, linkedin_and_name), com ou sem DOM. Extraído para
 * função própria porque é usado tanto pela consulta completa
 * (consultarContatoAtual) quanto pela resolução automática por slug
 * (autoResolverIdentidade) — nunca duplicar esta lógica entre as duas.
 */
function aplicarContatoEncontrado(resp) {
  state.criterio = resp.status;
  state.confianca = resp.confianca || null;
  state.conflitos = Array.isArray(resp.conflitos) ? resp.conflitos : [];
  state.verificadoEm = resp.verificadoEm || null;
  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.encontrado;
  state.sincronizarPendente = false;
  state.sincronizarErro = null;
  // Consulta explícita ou automática — descarta qualquer rascunho de
  // observações não salvo e assume o valor confirmado no servidor.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  // Empresa/responsável editáveis precisam das duas listas — mesmo cache já
  // usado pelo formulário de cadastro.
  garantirEmpresasCarregadas({ forcar: true }).then(() => {
    if (state.phase === "found") renderPanel();
  });
  garantirResponsaveisCarregados().then(() => {
    if (state.phase === "found") renderPanel();
  });
  // Jornada comercial: pedida DEPOIS da identificação, nunca junto — a
  // identificação precisa responder rápido, e o histórico é uma consulta a
  // mais. Estado zerado antes, para nunca exibir a jornada do contato
  // anterior enquanto a nova não chega.
  state.jornada = null;
  state.jornadaErro = null;
  carregarJornada();
  // Detecção automática de relacionamento (convite/aceite) — só entra no
  // universo elegível (ver REL_STATUS_ELEGIVEIS); fora dele, é sempre no-op
  // sem nenhum observer criado.
  iniciarObservacaoRelacionamento(resp.contact, requestGeneration);
}

/**
 * Resolução automática por identidade — dispara em TODA troca de perfil
 * válida, com ou sem o painel aberto (nunca exige clique manual para o caso
 * comum de um contato já vinculado por LinkedIn). O primeiro passo NUNCA lê o
 * DOM: os Níveis 1/2 do background resolvem só pelo slug já presente na URL.
 * DOM só entra como fallback/enriquecimento — se o slug não bastar (contato
 * ainda sem LinkedIn vinculado, ou caso de Nível 3/4), delega para o fluxo
 * completo já existente (consultarContatoAtual), que também cobre cadastro.
 *
 * Reaproveita o mesmo guard de `state.busy`/`requestGeneration` do fluxo
 * completo — nunca duas consultas em voo para o mesmo perfil, e uma resposta
 * de um perfil trocado nunca é aplicada ao perfil errado. Mantém `phase =
 * "loading"` durante os dois passos (slug-only + fallback) — nunca declara
 * "não encontrado" enquanto a resolução automática ainda está em andamento.
 */
// Bug real corrigido nesta tarefa: antes, se uma troca de perfil chegasse
// enquanto a resolução automática do perfil ANTERIOR ainda estava em voo, o
// guard `state.busy` simplesmente descartava a chamada nova — e nada
// reagendava a resolução do perfil ATUAL depois que a antiga terminasse
// (`consultarContatoAtual`, o fluxo manual, já se reagenda num caso
// equivalente; este não se reagendava). Resultado prático: um perfil aberto
// logo em seguida de outro podia nunca ter sua identificação automática
// disparada — só um clique manual (ou uma navegação de volta) resolvia.
let reagendarAutoResolucao = false;

async function autoResolverIdentidade() {
  if (state.busy) {
    reagendarAutoResolucao = true;
    return;
  }
  reagendarAutoResolucao = false;
  const linkedinUrl = state.currentUrl;
  if (!linkedinUrl) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.phase = "loading";
  state.message = FEEDBACK.consultando;
  state.contact = null;
  state.ambiguousContacts = [];
  renderPanel();

  let delegouParaFallback = false;
  try {
    logDiag("BUSCA", "resolução automática por slug (sem DOM)", { url: linkedinUrl });
    const resp = await enviarMensagem({
      type: "GET_CONTACT_BY_LINKEDIN",
      linkedinUrl,
      nome: null,
      empresa: null,
      somenteSlug: true,
    });
    state.busy = false;

    // Perfil trocou durante a consulta — descarta; o reagendamento no
    // `finally` abaixo garante que o perfil atual tenha a própria tentativa.
    if (minhaGeracao !== requestGeneration) return;

    if (!resp.ok) {
      aplicarErro(resp);
      renderPanel();
      return;
    }

    if (
      resp.status === "exact_linkedin" ||
      resp.status === "linkedin_original_match" ||
      resp.status === "linkedin_and_name"
    ) {
      aplicarContatoEncontrado(resp);
      renderPanel();
      return;
    }

    // Slug sozinho não bastou — cai para o fluxo completo (lê o DOM agora,
    // como fallback/enriquecimento), que cobre Níveis 3/4 e o cadastro.
    // `consultarContatoAtual` passa a ser dono de `state.busy` a partir daqui.
    delegouParaFallback = true;
    consultarContatoAtual();
  } finally {
    // Defensivo: qualquer exceção inesperada acima (nunca deveria acontecer)
    // nunca deixa `state.busy` travado em `true` para sempre — sem isto, o
    // painel ficaria preso em "loading" e nem o clique manual funcionaria.
    if (!delegouParaFallback) {
      state.busy = false;
      if (reagendarAutoResolucao) {
        reagendarAutoResolucao = false;
        setTimeout(autoResolverIdentidade, 0);
      }
    }
  }
}

/**
 * Núcleo da detecção (Seções 2, 4 e 6 do pedido) — sempre consulta o Supabase
 * ao vivo, nunca reprocessa estado local antigo. `{background:true}` é usado
 * pela reverificação automática de retomada de foco (Seção 7): mantém o
 * conteúdo já exibido em vez de trocar para "loading" cheio, só acrescenta o
 * aviso "Verificação desatualizada" enquanto a resposta fresca não chega.
 */
async function consultarContatoAtual({ background = false } = {}) {
  if (state.busy) return;
  const linkedinUrl = normalizeLinkedinUrl(location.href);
  if (!linkedinUrl) return;

  // Relê nome/empresa visíveis na página AGORA (Seção 6, item 2) — nunca usa
  // um valor extraído antes. Uma exceção aqui (DOM do LinkedIn mudou de jeito
  // inesperado) nunca pode interromper a consulta — segue com campos vazios.
  let dadosExtraidos;
  try {
    dadosExtraidos = extractLinkedinProfileData();
  } catch (err) {
    logDiag("PANEL", "extractLinkedinProfileData() lançou — seguindo com campos vazios", err);
    dadosExtraidos = { nome: "", cargo: "", empresa: "" };
  }

  const minhaGeracao = requestGeneration;
  state.busy = true;
  if (background) {
    state.verificacaoDesatualizada = true;
  } else {
    state.phase = "loading";
    state.message = FEEDBACK.consultando;
    // Limpa resultado anterior imediatamente (Seção 6, item 3) — nunca deixa
    // o contato/estado do perfil anterior visível durante a nova consulta.
    state.contact = null;
    state.ambiguousContacts = [];
    state.jornada = null;
    state.jornadaErro = null;
  }
  renderPanel();

  logDiag("BUSCA", "consultando", {
    url: linkedinUrl,
    nome: Boolean(dadosExtraidos.nome),
    empresa: Boolean(dadosExtraidos.empresa),
  });
  const resp = await enviarMensagem({
    type: "GET_CONTACT_BY_LINKEDIN",
    linkedinUrl,
    nome: dadosExtraidos.nome,
    empresa: dadosExtraidos.empresa,
  });
  state.busy = false;
  state.verificacaoDesatualizada = false;
  state.ultimaConsultaEm = Date.now();

  // Perfil mudou enquanto esta consulta estava em andamento — descarta a
  // resposta desatualizada (seria do perfil anterior) e, se o painel segue
  // aberto no perfil novo, dispara a consulta correta agora.
  if (minhaGeracao !== requestGeneration) {
    logDiag("BUSCA", "resposta descartada — perfil mudou durante a consulta", { url: linkedinUrl });
    if (state.panelOpen && state.phase === "idle") consultarContatoAtual();
    return;
  }

  if (!resp.ok) {
    // Nunca converte erro de rede/permissão em "not_found" (Seção 5/11) —
    // fase própria, sempre distinguível do estado "não encontrado".
    logDiag("BUSCA", "erro", { url: linkedinUrl, code: resp.code });
    aplicarErro(resp);
    renderPanel();
    return;
  }

  logDiag("BUSCA", "resultado", {
    url: linkedinUrl,
    status: resp.status,
    candidatos: Array.isArray(resp.candidates) ? resp.candidates.length : resp.contact ? 1 : 0,
  });
  aplicarStatusResolucao(resp, dadosExtraidos, linkedinUrl, minhaGeracao);
}

/**
 * Único ponto que traduz uma resposta de GET_CONTACT_BY_LINKEDIN em fase do
 * painel — extraído de `consultarContatoAtual` para ser reaproveitado
 * também por `reresolverContatoAoSelecionarEmpresa` (o usuário seleciona a
 * Empresa e o painel refaz a resolução imediatamente, com o mesmo critério
 * de decisão, nunca uma segunda régua). `dadosExtraidos` preenche o
 * formulário de cadastro quando o resultado ainda não é um contato
 * confirmado; sempre o retrato mais atual da tela (extraído do DOM ou, na
 * re-resolução por empresa, o que já estava em `state.extracted`).
 */
function aplicarStatusResolucao(resp, dadosExtraidos, linkedinUrl, minhaGeracao) {
  state.criterio = resp.status;
  state.confianca = resp.confianca || null;
  state.conflitos = Array.isArray(resp.conflitos) ? resp.conflitos : [];
  state.verificadoEm = resp.verificadoEm || null;

  if (resp.status === "ambiguous") {
    // Nunca decide sozinho qual contato é o certo — bloqueia qualquer ação
    // além de consultar de novo ou abrir cada registro manualmente no CRM.
    state.phase = "ambiguous";
    state.contact = null;
    state.ambiguousContacts = resp.candidates || [];
    state.message = "";
  } else if (resp.status === "exact_name_and_company") {
    state.phase = "found_by_name_company";
    state.contact = resp.contact;
    state.message = FEEDBACK.encontradoPorNomeEmpresa;
    state.sincronizarPendente = false;
    state.sincronizarErro = null;
  } else if (
    resp.status === "exact_linkedin" ||
    resp.status === "linkedin_original_match" ||
    resp.status === "linkedin_and_name"
  ) {
    aplicarContatoEncontrado(resp);
  } else if (resp.status === "possible_match") {
    // Nome compatível, mas empresa ausente/ambígua (nível 4) — nunca confirma
    // sozinho: mostra o formulário de cadastro normal, com um aviso de
    // possível duplicidade em cima, exigindo revisão antes de prosseguir.
    state.phase = "possible_match";
    state.contact = resp.contact;
    state.message = FEEDBACK.possivelMatch;
    aplicarDadosExtraidosParaCadastro(dadosExtraidos, linkedinUrl);
    if (!state.extracted.nome) tentarCompletarExtracao(minhaGeracao);
  } else {
    state.phase = "not_found";
    state.contact = null;
    state.message = FEEDBACK.naoEncontrado;
    aplicarDadosExtraidosParaCadastro(dadosExtraidos, linkedinUrl);
    // Extração pode ter rodado antes do cabeçalho do perfil terminar de
    // renderizar (SPA) — tenta completar em segundo plano, sem bloquear a
    // exibição imediata do que já foi extraído.
    if (!state.extracted.nome) tentarCompletarExtracao(minhaGeracao);
  }

  if (state.phase === "not_found" || state.phase === "possible_match") {
    garantirEmpresasCarregadas({ forcar: true }).then(() => {
      if (state.phase === "not_found" || state.phase === "possible_match") renderPanel();
    });
    garantirResponsaveisCarregados().then(() => {
      if (state.phase === "not_found" || state.phase === "possible_match") renderPanel();
    });
  }
  renderPanel();
}

// Geração PRÓPRIA da re-resolução por empresa (não `requestGeneration`, que
// conta troca de PERFIL) — trocar a empresa rapidamente (A depois B, antes da
// resposta de A voltar) nunca deixa a resposta desatualizada de A sobrescrever
// o resultado de B. Mesmo princípio de `minhaGeracao`/`requestGeneration` já
// usado no resto do arquivo, só que escopado a "última seleção de empresa".
let empresaResolucaoGeracao = 0;

/**
 * Dispara ao selecionar uma Empresa no formulário de cadastro (fases
 * "not_found"/"possible_match") — Seção 1 do pedido: refaz a resolução do
 * contato IMEDIATAMENTE com a empresa escolhida como sinal forte (mesmo
 * Nível 3 de handleGetContact/background.js, nunca uma segunda régua de
 * dedupe/resolução aqui). Nunca exige fechar/reabrir o painel nem recarregar
 * a página — a troca de valor do <select> já é o gatilho.
 */
async function reresolverContatoAoSelecionarEmpresa(empresaId) {
  if (state.phase !== "not_found" && state.phase !== "possible_match") return;
  const linkedinUrl = state.extracted.linkedinUrl;
  if (!linkedinUrl) return;

  const minhaGeracaoEmpresa = ++empresaResolucaoGeracao;
  const minhaGeracaoPerfil = requestGeneration;
  state.busy = true;
  renderPanel();

  logDiag("BUSCA", "re-resolução por empresa selecionada", { url: linkedinUrl, empresaId });
  const resp = await enviarMensagem({
    type: "GET_CONTACT_BY_LINKEDIN",
    linkedinUrl,
    nome: state.extracted.nome || null,
    empresa: null,
    empresaId,
  });
  state.busy = false;

  // Perfil trocou (navegação) OU o usuário já escolheu outra empresa antes
  // desta resposta voltar — descarta, é resposta velha de qualquer jeito.
  if (minhaGeracaoPerfil !== requestGeneration || minhaGeracaoEmpresa !== empresaResolucaoGeracao) {
    logDiag("BUSCA", "resposta de re-resolução por empresa descartada — geração mudou", {
      empresaId,
    });
    return;
  }

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  const dadosAtuais = {
    nome: state.extracted.nome,
    cargo: state.extracted.cargo,
    empresa: state.extracted.empresa,
  };
  aplicarStatusResolucao(resp, dadosAtuais, linkedinUrl, minhaGeracaoPerfil);
  // aplicarDadosExtraidosParaCadastro (chamada dentro de aplicarStatusResolucao
  // para not_found/possible_match) zera state.empresaEscolha de propósito —
  // correto quando o PERFIL mudou (perfil novo, nenhuma empresa faz sentido
  // mais), errado aqui: o usuário ACABOU de escolher esta empresa: mesmo sem
  // candidato encontrado nela, a escolha continua válida (é exatamente o
  // cenário "cadastrar contato novo nesta empresa") — restaura.
  if (state.phase === "not_found" || state.phase === "possible_match") {
    state.empresaEscolha = empresaId;
    renderPanel();
  }
}

/** Preenche o rascunho do formulário de cadastro (fases "not_found" e
 * "possible_match") a partir dos dados extraídos da página — nunca deixa
 * área/responsável/follow-up de um perfil anterior vazarem para este. */
function aplicarDadosExtraidosParaCadastro(dadosExtraidos, linkedinUrl) {
  state.extracted = { ...dadosExtraidos, linkedinUrl };
  state.empresaEscolha = "";
  state.prioridadeEscolha = "Média";
  state.extractionEditadoManualmente = false;
  // Sugestão calculada localmente a partir do cargo extraído, pelo mesmo
  // dicionário do CRM (sync:extension-area) — nunca um classificador paralelo
  // diferente. Usuário ainda pode trocar antes de salvar.
  state.areaEscolha = sugerirAreaPorCargo(dadosExtraidos.cargo);
  state.responsavelEscolha = "";
  state.followupEscolha = "";
  state.observacoesNovoContato = "";
}

/** Abre o contato no CRM em nova aba — mesma checagem de URL válida usada por
 * renderLinkAbrirNoCrm, para nunca montar um href quebrado. */
function abrirContatoNoCrm(contatoId) {
  if (!crmAppUrlValida()) return;
  const href = `${state.crmAppUrl.replace(/\/+$/, "")}/contatos/${encodeURIComponent(contatoId)}`;
  window.open(href, "_blank", "noopener,noreferrer");
}

/**
 * Ação explícita "Sincronizar LinkedIn" (Seção 9 do pedido) — só roda após a
 * confirmação inline (state.sincronizarPendente). Preenche apenas o LinkedIn/
 * linkedin_normalizado ausentes; nunca mescla contatos nem altera outros
 * campos (tudo isso é responsabilidade só do background/SYNC_LINKEDIN_AND_OPEN).
 * Em conflito (LinkedIn diferente já cadastrado), mostra o aviso inline e para
 * — nunca sincroniza automaticamente.
 */
async function sincronizarLinkedinContatoAtual() {
  if (state.busy || !state.contact) return;
  const linkedinUrl = normalizeLinkedinUrl(location.href);
  if (!linkedinUrl) return;

  const minhaGeracao = requestGeneration;
  const contatoId = state.contact.id;
  state.busy = true;
  state.sincronizarErro = null;
  state.message = FEEDBACK.sincronizando;
  renderPanel();

  const resp = await enviarMensagem({ type: "SYNC_LINKEDIN_AND_OPEN", id: contatoId, linkedinUrl });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    if (resp.code === "LINKEDIN_CONFLICT") {
      state.sincronizarErro = resp.message || FEEDBACK.linkedinConflito;
      renderPanel();
      return;
    }
    aplicarErro(resp);
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.sincronizarPendente = false;
  state.sincronizarErro = null;
  state.message = FEEDBACK.linkedinSincronizado;
  renderPanel();
  abrirContatoNoCrm(contatoId);
}

const TENTATIVAS_EXTRACAO = 5;
const INTERVALO_EXTRACAO_MS = 400;

/**
 * A extração inicial roda assim que a consulta termina, mas o LinkedIn é uma
 * SPA — o cabeçalho do perfil pode ainda não ter renderizado nesse instante,
 * mesmo com document_idle já disparado. Tenta de novo algumas vezes (bounded:
 * no máximo 5 × 400ms = 2s), só preenchendo campos que ainda estejam vazios.
 * Nunca sobrescreve um valor que o usuário já editou manualmente
 * (state.extractionEditadoManualmente) nem um valor que a extração já tenha
 * encontrado. Cancela sozinho se o perfil mudar ou a fase não for mais
 * "not_found" (painel fechado, contato cadastrado, etc.).
 */
async function tentarCompletarExtracao(minhaGeracao) {
  for (let tentativa = 0; tentativa < TENTATIVAS_EXTRACAO; tentativa++) {
    await new Promise((resolve) => setTimeout(resolve, INTERVALO_EXTRACAO_MS));
    if (minhaGeracao !== requestGeneration) return;
    if (state.phase !== "not_found" || state.extractionEditadoManualmente) return;
    if (state.extracted && state.extracted.nome) return;

    let dados;
    try {
      dados = extractLinkedinProfileData();
    } catch (err) {
      logDiag(
        "PANEL",
        "tentarCompletarExtracao: extractLinkedinProfileData() lançou, tentando de novo",
        err,
      );
      continue;
    }
    if (!dados.nome && !dados.cargo && !dados.empresa) continue;

    if (state.extracted) {
      if (!state.extracted.nome && dados.nome) state.extracted.nome = dados.nome;
      if (!state.extracted.cargo && dados.cargo) {
        state.extracted.cargo = dados.cargo;
        // Só recalcula a sugestão se o cargo só chegou agora (a guarda
        // extractionEditadoManualmente no topo do loop já garante que o
        // usuário ainda não tocou em nada manualmente até aqui).
        state.areaEscolha = sugerirAreaPorCargo(dados.cargo);
      }
      if (!state.extracted.empresa && dados.empresa) state.extracted.empresa = dados.empresa;
    }
    renderPanel();
    return;
  }
}

async function cadastrarContatoAtual() {
  if (state.busy || !state.extracted) return;
  const { nome, cargo, empresa, linkedinUrl } = state.extracted;
  // Defesa extra além do botão desabilitado (atualizarBotaoCadastrar) — nunca
  // cadastra sem nome, mesmo que o clique chegue de outra forma.
  if (!nome || !nome.trim()) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.cadastrando;
  renderPanel();

  const msg = {
    type: "CREATE_CONTACT_IF_NOT_EXISTS",
    nome,
    cargo,
    area: state.areaEscolha,
    linkedinUrl,
    prioridade: state.prioridadeEscolha,
    responsavelId: state.responsavelEscolha,
    proximoFollowup: state.followupEscolha,
    observacoes: state.observacoesNovoContato,
  };
  if (state.empresaEscolha === OPCAO_NOVA_EMPRESA) {
    msg.novaEmpresaNome = empresa;
  } else if (state.empresaEscolha) {
    msg.empresaId = state.empresaEscolha;
  }

  const resp = await enviarMensagem(msg);
  state.busy = false;

  // Perfil mudou enquanto o cadastro estava em andamento — o contato foi
  // criado normalmente no CRM, mas não deve ser exibido como se fosse do
  // perfil que está na tela agora.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    renderPanel();
    return;
  }

  // Empresa nova pode ter sido criada como parte do cadastro — a lista
  // cacheada fica desatualizada até a próxima vez que o painel carregar
  // empresas do zero; não é grave (raramente se cadastra 2 empresas novas
  // seguidas no mesmo perfil), mas invalida o cache para refletir a próxima vez.
  if (resp.empresaCriada) state.empresasCarregadas = false;

  state.phase = "found";
  state.contact = resp.contact;
  state.message = resp.alreadyExists ? FEEDBACK.jaCadastrado : FEEDBACK.cadastradoSucesso;
  // resp.contact já vem com observações confirmadas (o POST usa o mesmo
  // select com embeds) — nenhum draft local pendente neste ponto.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  renderPanel();
}

async function atualizarStatusContatoAtual(novoStatus) {
  if (state.busy || !state.contact) return;
  if (novoStatus === state.contact.status) return; // no-op, já está nesse status

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  // statusAnterior/dataPrimeiraAbordagemAnterior: o painel já exibe o contato
  // com esses valores — informar aqui elimina o SELECT prévio que o
  // background faria de outro modo (achado de performance desta auditoria).
  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: novoStatus,
    statusAnterior: state.contact.status,
    dataPrimeiraAbordagemAnterior: state.contact.data_primeira_abordagem,
    linkedinNormalizado: state.contact.linkedin_normalizado,
    empresaId: state.contact.empresa_id ?? null,
    responsavelId: state.contact.responsavel_id ?? null,
  });
  state.busy = false;

  // Perfil mudou enquanto a atualização estava em andamento — o status foi
  // salvo normalmente no CRM, mas o painel já está em outro perfil.
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

/**
 * Confirma a troca para "Perdido" com o(s) motivo(s) estruturado(s) já
 * selecionados em state.perdaPendente — mesmo gate do MotivoPerdaDialog do
 * CRM (exige 1+ motivo, observação é só complementar). Nunca chamada
 * diretamente pelo clique no botão "Perdido" (ver onPanelBodyClick), que só
 * abre o gate; salvar de fato só acontece aqui.
 */
async function confirmarPerdaContatoAtual() {
  if (state.busy || !state.contact || !state.perdaPendente) return;
  if (state.perdaPendente.motivos.length === 0) return;

  const minhaGeracao = requestGeneration;
  const { motivos, observacao } = state.perdaPendente;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_STATUS",
    id: state.contact.id,
    status: "Perdido",
    statusAnterior: state.contact.status,
    dataPrimeiraAbordagemAnterior: state.contact.data_primeira_abordagem,
    linkedinNormalizado: state.contact.linkedin_normalizado,
    perdaMotivos: motivos,
    motivoPerda: observacao || null,
    empresaId: state.contact.empresa_id ?? null,
    responsavelId: state.contact.responsavel_id ?? null,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.perdaPendente = null;
  state.message = FEEDBACK.statusConfirmado;
  renderPanel();
}

async function alterarPrioridadeContatoAtual(novaPrioridade) {
  if (state.busy || !state.contact) return;
  if (novaPrioridade === state.contact.prioridade) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_PRIORIDADE",
    id: state.contact.id,
    prioridade: novaPrioridade,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.prioridadeConfirmada;
  renderPanel();
}

/**
 * Atualiza um ou mais campos "simples" do contato existente (área, empresa,
 * responsável, próximo follow-up manual — Seção 4/5 do pedido) — mesmo
 * padrão de alterarPrioridadeContatoAtual: salva imediato no CRM ao trocar o
 * valor, confirma com o próprio retorno (UPDATE_CONTACT_FIELDS, sem request
 * de confirmação separado no background) e atualiza o painel.
 */
async function atualizarCampoContatoAtual(patchParcial) {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_FIELDS",
    id: state.contact.id,
    ...patchParcial,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.campoConfirmado;
  renderPanel();
}

async function reagendarFollowupContatoAtual() {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  // statusAtual: o próprio painel já exibe esse status — informar aqui
  // elimina o SELECT prévio que o background faria de outro modo (achado de
  // performance desta auditoria). proximoFollowupAtual (fechamento de
  // 2026-08-25, 3ª reavaliação): mesmo valor já exibido pelo painel — vira
  // trava de concorrência (CAS) e "prazo anterior" do registro histórico no
  // background, sem round-trip extra.
  const resp = await enviarMensagem({
    type: "REAGENDAR_FOLLOWUP",
    id: state.contact.id,
    statusAtual: state.contact.status,
    proximoFollowupAtual: state.contact.proximo_followup ?? null,
    empresaId: state.contact.empresa_id ?? null,
    responsavelId: state.contact.responsavel_id ?? null,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message = FEEDBACK.followupConfirmado;
  renderPanel();
}

/**
 * "Ainda não aceitou"/"Ainda sem confirmação"/"Ainda sem resposta" — a ÚNICA
 * ação que conta verificação de aceite (nunca reagendarFollowupContatoAtual,
 * que continua sem contar nada). Mesma régua/mesmo contador do CRM
 * (registrarVerificacaoAceiteMut, useAtividadesData.ts) — a etapa (1ª, 2ª/
 * última, ou já em "Verificações sem aceite") é sempre reconhecida a partir
 * de status + verificacoes_convite, nunca escolhida pelo usuário.
 */
async function registrarVerificacaoAceiteContatoAtual() {
  if (state.busy || !state.contact) return;

  const minhaGeracao = requestGeneration;
  const contagemAtual = state.contact.verificacoes_convite || 0;
  state.busy = true;
  state.message = FEEDBACK.atualizando;
  renderPanel();

  const resp = await enviarMensagem({
    type: "REGISTRAR_VERIFICACAO_ACEITE",
    id: state.contact.id,
    status: state.contact.status,
    contagemAtual,
    // Prazo vigente antes desta verificação — vira "prazo anterior" do
    // registro histórico no background (mesmo padrão de
    // reagendarFollowupContatoAtual acima).
    proximoFollowupAtual: state.contact.proximo_followup ?? null,
    empresaId: state.contact.empresa_id ?? null,
    responsavelId: state.contact.responsavel_id ?? null,
  });
  state.busy = false;

  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    aplicarErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.phase = "found";
  state.contact = resp.contact;
  state.message =
    resp.resultado && resp.resultado.moverParaCategoriaEspecial
      ? FEEDBACK.verificacaoAceiteSemAceite
      : FEEDBACK.verificacaoAceiteConfirmada;
  renderPanel();
  // Jornada (marcos/verificações/estado) depende de verificacoes_convite —
  // mesmo padrão de "recarregar-jornada": busca de novo em vez de deixar o
  // painel informativo desatualizado até o usuário abrir outro perfil.
  carregarJornada();
}

/**
 * Salva observações — só é acionado pelo clique explícito em "Salvar" (nunca
 * automaticamente a cada tecla). Em caso de erro, NUNCA troca state.phase
 * para "error" (isso substituiria o painel inteiro e perderia o texto
 * digitado) — mostra o erro inline, mantendo o textarea com o conteúdo do
 * usuário intacto (state.observacoesEditadas nunca é limpo no caminho de erro).
 */
async function salvarObservacoesContatoAtual() {
  if (state.busy || !state.contact) return;
  const valor =
    state.observacoesEditadas !== null
      ? state.observacoesEditadas
      : state.contact.observacoes || "";

  const minhaGeracao = requestGeneration;
  state.busy = true;
  state.observacoesEstado = "salvando";
  state.observacoesErro = null;
  renderPanel();

  const resp = await enviarMensagem({
    type: "UPDATE_CONTACT_OBSERVACOES",
    id: state.contact.id,
    observacoes: valor,
  });
  state.busy = false;

  // Perfil mudou enquanto salvava — não aplica a resposta ao perfil errado
  // (o valor já foi salvo no CRM normalmente, só não é refletido aqui).
  if (minhaGeracao !== requestGeneration) return;

  if (!resp.ok) {
    state.observacoesEstado = "erro";
    state.observacoesErro = mensagemDeErro(resp);
    if (resp.contact) state.contact = resp.contact;
    renderPanel();
    return;
  }

  state.contact = resp.contact;
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.message = FEEDBACK.observacoesSalvas;
  renderPanel();
}

// ---------------------------------------------------------------------------
// DETECÇÃO AUTOMÁTICA DE RELACIONAMENTO (convite enviado / aceite) —
// observa a interface, nunca decide regra comercial. A extensão NUNCA clica
// em Conectar, nunca envia convite/mensagem: só interpreta o que já está na
// tela depois de uma ação manual do usuário (ou de uma visita normal a um
// perfil já conectado).
//
// Separação obrigatória: esta seção só produz um ESTADO OBSERVADO (CONNECTED
// | INVITATION_PENDING | CONNECT_AVAILABLE | UNKNOWN) + confiança (CONFIRMED
// | PROBABLE | INDETERMINATE). A decisão de QUE TRANSIÇÃO DE STATUS/CADÊNCIA
// isso implica pertence só ao background.js (que por sua vez só chama as
// mesmas funções mirroradas de src/lib/crm — nunca uma segunda regra aqui).
// ---------------------------------------------------------------------------

function normalizarTextoRelacionamento(texto) {
  return (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const REL_ALIASES_PENDENTE = ["pendente", "pending"];
const REL_ALIASES_CONECTAR = ["conectar", "connect"];
const REL_ALIASES_MENSAGEM = ["mensagem", "message"];

// Grau de conexão ("1º"/"1st", "2º"/"2nd", "3º"/"3rd") — SEMPRE evidência
// AUXILIAR na detecção de relacionamento (nunca gate, nunca decide sozinho
// contra uma ação explícita). Dois padrões, do mais para o menos confiável:
//
// 1) REL_PADRAO_GRAU_LEAF — texto ISOLADO de um elemento-folha inteiro (o
//    caso comum: o LinkedIn normalmente renderiza o grau em um elemento
//    próprio, separado do nome/botões).
// 2) REL_REGEX_GRAU_EMBUTIDO — grau embutido dentro do texto do PRÓPRIO
//    heading do nome (fallback defensivo para variações de marcação que
//    grudam o grau no nome) — nunca aplicado à section inteira.
//
// Nenhum dos dois varre `secao.textContent` (todo o cabeçalho concatenado:
// localização, contadores de conexões/seguidores, conexões em comum,
// badges de sugestão) — ver `encontrarGrauConexao` abaixo para a causa-raiz
// que isso corrige.
const REL_PADRAO_GRAU_LEAF = /^[•·]?\s*([1-3])\s*(?:st|nd|rd|[ºªo°])\s*[•·]?\s*$/i;
const REL_REGEX_GRAU_EMBUTIDO = /(^|[\s•·(,])([1-3])\s*(st|nd|rd|º|o|°)(?=$|[\s•·).,])/i;

/**
 * Grau de conexão observado ("1"|"2"|"3"|null) — NUNCA lido de
 * `secao.textContent` inteiro (causa-raiz do bug real 2026-09-02: um perfil
 * "2º + Pendente" deixava de ser reconhecido porque QUALQUER "1º"/"1st"
 * solto em qualquer lugar da section — conexões em comum, sugestões, outros
 * badges — contaminava a leitura de grau e o código antigo tratava
 * grau-contaminado + Pendente como "sinais contraditórios" -> UNKNOWN,
 * descartando a leitura de Pendente que já estava correta. Corrigido
 * restringindo a leitura a (1) um elemento-folha cujo texto PRÓPRIO seja
 * SÓ o grau, ou (2) o texto do heading do nome — nunca mais o resto da
 * section.
 */
function encontrarGrauConexao(secao, headingNome) {
  for (const el of secao.querySelectorAll("*")) {
    if (el.children && el.children.length > 0) continue;
    if (el === headingNome) continue;
    const texto = limparEspacos(el.textContent);
    if (!texto) continue;
    const m = REL_PADRAO_GRAU_LEAF.exec(texto);
    if (m) return m[1];
  }
  const textoHeading = headingNome ? headingNome.textContent || "" : "";
  const mHeading = REL_REGEX_GRAU_EMBUTIDO.exec(textoHeading);
  return mHeading ? mHeading[2] : null;
}

/** Todo elemento clicável (texto OU aria-label) dentro da SECTION do
 * cabeçalho — nunca fora dela (cards laterais, "Pessoas que você talvez
 * conheça", anúncios). Inclui `[role="button"]` além de `<button>/<a>`
 * (endurecimento desta auditoria: nunca validado ao vivo contra o LinkedIn
 * real — várias ações de UI de apps React/Ember modernos, LinkedIn incluso,
 * são `<div role="button">`/componente customizado em vez de `<button>`
 * nativo; excluir esse caso faria `perfilProntoParaRelacionamento` nunca
 * ficar `true` e a observação nunca confirmar nada, mesmo com o cabeçalho
 * carregado). */
function coletarAcoesRelacionamento(secao) {
  const nodos = secao.querySelectorAll('button, a, [role="button"]');
  const acoes = [];
  for (const nodo of nodos) {
    const texto = normalizarTextoRelacionamento(nodo.textContent);
    const ariaLabel = normalizarTextoRelacionamento(nodo.getAttribute("aria-label"));
    if (!texto && !ariaLabel) continue;
    acoes.push({ texto, ariaLabel });
  }
  return acoes;
}

function algumaAcaoContem(acoes, aliases) {
  return acoes.some((a) =>
    aliases.some((alias) => a.texto.includes(alias) || a.ariaLabel.includes(alias)),
  );
}

/**
 * PROFILE_READY (nunca "navegação terminou"): a section do cabeçalho existe
 * E contém ao menos um elemento de ação reconhecível — nunca classifica
 * durante o esqueleto de carregamento (sem nenhum botão/aria-label ainda).
 * Ausência de elemento aqui é "ainda não sei", nunca "não aceitou".
 */
function perfilProntoParaRelacionamento(secao) {
  return Boolean(secao) && coletarAcoesRelacionamento(secao).length > 0;
}

/**
 * Observação pura da interface — combina evidências independentes, nunca
 * decide por uma classe CSS isolada (as classes do LinkedIn são tokens de
 * build instáveis, mesmo argumento já usado em extractLinkedinProfileData).
 *
 * HIERARQUIA DE EVIDÊNCIAS (precedência deliberada, endurecida 2026-09-02):
 *   1. Pendente/Pending — ação explícita, escopo restrito a botão/link/
 *      [role=button] de verdade (coletarAcoesRelacionamento). O sinal mais
 *      inequívoco que existe: o LinkedIn só mostra isso quando há convite
 *      realmente pendente. Decide sozinho, SEMPRE — nenhuma outra evidência
 *      (grau incluído) pode rebaixá-lo para UNKNOWN.
 *   2. Grau 1º/1st (agora lido de um elemento-folha isolado ou do heading do
 *      nome — nunca da section inteira, ver encontrarGrauConexao) + botão
 *      "Conectar" simultâneos é a única contradição que ainda bloqueia
 *      (não deveria acontecer de verdade: já conectado E convite oferecido
 *      não coexistem legitimamente) -> UNKNOWN.
 *   3. Grau 1º/1st sozinho -> CONNECTED confirmado.
 *   4. "Conectar"/"Connect" -> CONNECT_AVAILABLE confirmado.
 *   5. Só "Mensagem"/"Message", sem nenhum dos anteriores -> CONNECTED
 *      PROBABLE (pode ser conexão real com degree badge ainda não
 *      renderizado, ou InMail-eligible sem conexão — nunca confirma sozinho).
 *   6. Nada reconhecível -> UNKNOWN/INDETERMINATE.
 *
 * Grau 2º/3º NUNCA aparece nesta hierarquia como sinal decisório — é sempre
 * auxiliar (registrado em `evidencias` só para diagnóstico/explicabilidade).
 */
function detectarRelacionamentoLinkedin() {
  const headingNome = acharHeadingDoNome();
  if (!headingNome)
    return { estado: "UNKNOWN", confianca: "INDETERMINATE", evidencias: ["sem_heading_nome"] };
  const secao = acharSecaoDoCabecalho(headingNome);
  if (!perfilProntoParaRelacionamento(secao)) {
    return { estado: "UNKNOWN", confianca: "INDETERMINATE", evidencias: ["secao_sem_acoes_ainda"] };
  }

  const acoes = coletarAcoesRelacionamento(secao);
  const grauConexao = encontrarGrauConexao(secao, headingNome); // "1"|"2"|"3"|null — sempre auxiliar
  const temGrau1 = grauConexao === "1";
  const temPendente = algumaAcaoContem(acoes, REL_ALIASES_PENDENTE);
  const temConectar = algumaAcaoContem(acoes, REL_ALIASES_CONECTAR);
  const temMensagem = algumaAcaoContem(acoes, REL_ALIASES_MENSAGEM);

  const evidencias = [];
  if (grauConexao) evidencias.push(`grau_${grauConexao}o`);
  if (temPendente) evidencias.push("acao_pendente");
  if (temConectar) evidencias.push("acao_conectar");
  if (temMensagem) evidencias.push("acao_mensagem");

  if (temPendente) return { estado: "INVITATION_PENDING", confianca: "CONFIRMED", evidencias };
  if (temGrau1 && temConectar) return { estado: "UNKNOWN", confianca: "INDETERMINATE", evidencias };
  if (temGrau1) return { estado: "CONNECTED", confianca: "CONFIRMED", evidencias };
  if (temConectar) return { estado: "CONNECT_AVAILABLE", confianca: "CONFIRMED", evidencias };
  // Sinal médio isolado (só "Mensagem", sem Conectar/Pendente/grau 1º) — pode
  // ser conexão já feita com o degree badge não renderizado ainda; nunca
  // confirma sozinho, sempre PROBABLE.
  if (temMensagem) return { estado: "CONNECTED", confianca: "PROBABLE", evidencias };
  return { estado: "UNKNOWN", confianca: "INDETERMINATE", evidencias };
}

const REL_MAX_TENTATIVAS = 20;
const REL_ESPERA_MAX_MS = 8000;
const REL_DEBOUNCE_MS = 150;
// CAUSA-RAIZ REAL (auditoria 2026-08-25, motivada por relatos recorrentes de
// "a extensão não percebe o convite que acabei de enviar, só depois de sair
// e voltar no perfil"): a versão anterior desligava o MutationObserver para
// sempre assim que a PRIMEIRA leitura CONFIRMED aparecia — inclusive uma
// leitura sem nenhuma ação real a tomar (CONNECT_AVAILABLE, "sem_alteracao"
// no background). Um perfil "Não conectado" quase sempre confirma
// CONNECT_AVAILABLE no primeiro scan (o botão "Conectar" já está lá), então
// o observer morria em ~150ms e nunca mais via nada — inclusive o próprio
// "Conectar" virando "Pendente" segundos depois, na MESMA aba, por ação do
// usuário. O ciclo agora só termina quando o status deixa de pertencer a
// REL_STATUS_ELEGIVEIS (ex.: acabou de confirmar "Conectado" — nada mais a
// observar) ou o perfil muda — nunca só por ter classificado uma vez.
const REL_ESTABILIDADE_MIN_LEITURAS = 2;
const REL_CONFIRMACAO_DELAY_MS = 250;
const REL_ESTABILIDADE_MAX_TENTATIVAS = 4;
const REL_POLL_FALLBACK_MS = 5000;
const REL_DETECTOR_VERSION = "2026-08-25.1";

function pararObservacaoRelacionamento() {
  if (observadorRelacionamento) {
    observadorRelacionamento.disconnect();
    observadorRelacionamento = null;
  }
  if (timeoutRelacionamento) {
    clearTimeout(timeoutRelacionamento);
    timeoutRelacionamento = null;
  }
  if (pollFallbackRelacionamento) {
    clearInterval(pollFallbackRelacionamento);
    pollFallbackRelacionamento = null;
  }
  relacionamentoGeracaoAtiva = null;
}

/**
 * Envia a observação CONFIRMADA E ESTÁVEL ao background — só ele decide a
 * regra comercial (transição de status, cadência, idempotência, CAS). Nunca
 * reimplementa isso aqui. Devolve o contato ATUALIZADO (ou `null` se a
 * sincronização falhou/o perfil já trocou) para o chamador decidir se o
 * ciclo de observação continua — a próxima chamada de CAS precisa do
 * `statusAtual` fresco, não do valor com que o ciclo começou.
 */
async function sincronizarRelacionamentoObservado(contato, resultado, minhaGeracao) {
  const resp = await enviarMensagem({
    type: "SYNC_RELATIONSHIP_OBSERVATION",
    id: contato.id,
    statusAtual: contato.status,
    verificacoesConvite: contato.verificacoes_convite || 0,
    proximoFollowup: contato.proximo_followup || null,
    dataPrimeiraAbordagem: contato.data_primeira_abordagem || null,
    observado: resultado.estado,
    empresaId: contato.empresa_id || null,
    responsavelId: contato.responsavel_id || null,
  });
  if (minhaGeracao !== requestGeneration) return null; // perfil trocou enquanto a sincronização estava em voo

  state.relacionamento.fase = resp.ok ? "sincronizado" : "erro";
  if (!resp.ok) {
    state.relacionamento.mensagem =
      "Perfil não pôde ser classificado com segurança — CRM não alterado.";
    renderPanel();
    return null;
  }
  let contatoAtualizado = contato;
  if (resp.acao === "transicao_convite_enviado") {
    state.relacionamento.mensagem = "Convite enviado detectado — CRM sincronizado.";
    contatoAtualizado = resp.contact || contato;
  } else if (resp.acao === "transicao_conectado") {
    state.relacionamento.mensagem = "Conectado detectado — CRM sincronizado.";
    contatoAtualizado = resp.contact || contato;
  } else if (resp.acao === "verificacao_registrada") {
    state.relacionamento.mensagem = "Convite ainda pendente — verificação de aceite registrada.";
    contatoAtualizado = resp.contact || contato;
  } else {
    // sem_alteracao: NO-OP (já sincronizado, verificação ainda não devida, ou
    // status atual fora do universo desta detecção) — nunca tratado como erro.
    state.relacionamento.mensagem = "Convite continua pendente — nenhuma alteração.";
  }
  if (state.contact && state.contact.id === contato.id) state.contact = contatoAtualizado;
  renderPanel();
  return contatoAtualizado;
}

/**
 * Ponto de entrada — chamado depois de um contato ser encontrado (Níveis
 * 1-4), só quando o status atual pertence ao universo que uma observação de
 * LinkedIn pode legitimamente afetar (família convite: "Não conectado",
 * "Convite enviado", "Não aceitou" — nunca a família agendamento, que já
 * está conectada no LinkedIn por definição).
 *
 * Idempotência via `relacionamentoGeracaoAtiva` (nunca mais via "fase
 * terminal" — ver nota grande acima das constantes REL_*): evita 2 ciclos
 * concorrentes para o MESMO perfil sem impedir que o ciclo já em andamento
 * continue vivo entre uma sincronização e a próxima.
 *
 * Arquitetura do ciclo (uma chamada = um perfil = uma geração):
 *   leitura -> CONFIRMED? -> estável em N leituras seguidas? -> sincroniza
 *   -> status ainda elegível? -> continua observando : encerra
 * Nunca decide nada sozinho: só produz um ESTADO OBSERVADO estável e manda
 * para o background, que já mirrora a regra central de src/lib/crm.
 */
function iniciarObservacaoRelacionamento(contato, minhaGeracao) {
  if (minhaGeracao !== requestGeneration) return; // geração já obsoleta — perfil trocou antes mesmo de começar
  if (relacionamentoGeracaoAtiva === minhaGeracao) return; // já observando este mesmo perfil, nunca duplica
  pararObservacaoRelacionamento();
  if (!REL_STATUS_ELEGIVEIS.includes(contato.status)) return;
  relacionamentoGeracaoAtiva = minhaGeracao;

  // Bookkeeping do CICLO — fechado sobre esta chamada, nunca em `state` (é
  // controle interno do detector, não algo que a UI renderiza). `contatoAtual`
  // é atualizado a cada sincronização bem-sucedida para que uma 2ª transição
  // na mesma aba (ex.: Convite enviado -> Conectado) use o `statusAtual`
  // fresco no CAS, nunca o valor com que o ciclo começou.
  let contatoAtual = contato;
  let tentativa = 0;
  let candidato = null;
  let candidatoContagem = 0;
  let tentativasEstabilidade = 0;
  let ultimoEstadoSincronizado = null;
  // Serialização por contato (achado real desta auditoria): sem isto, uma
  // mutação real chegando enquanto a sincronização anterior ainda está em
  // voo (o round-trip até o background/Supabase nunca é instantâneo) podia
  // disparar uma 2ª chamada concorrente para o MESMO contato. O CAS do
  // background já impede corrupção (só uma das duas escritas vence), mas
  // nunca deveria nem tentar a 2ª — aqui ela é coalescida: só a leitura mais
  // recente sobrevive, reavaliada assim que a 1ª terminar.
  let sincronizacaoEmVoo = false;
  let reavaliarAoTerminar = null;

  function ativo() {
    return minhaGeracao === requestGeneration && relacionamentoGeracaoAtiva === minhaGeracao;
  }

  function agendar(fn, ms) {
    if (timeoutRelacionamento) clearTimeout(timeoutRelacionamento);
    timeoutRelacionamento = setTimeout(fn, ms);
  }

  function iniciarPollFallback() {
    if (pollFallbackRelacionamento) return;
    // Rede de segurança LEVE — nunca a estratégia primária. O MutationObserver
    // já ativo cobre praticamente toda mudança real (childList/subtree/
    // characterData); isto só existe para o caso patológico de uma
    // atualização que não dispare nenhuma mutação observável.
    pollFallbackRelacionamento = setInterval(() => {
      if (!ativo()) {
        clearInterval(pollFallbackRelacionamento);
        pollFallbackRelacionamento = null;
        return;
      }
      rodar("fallback-poll");
    }, REL_POLL_FALLBACK_MS);
  }

  function registrarEvidenciaFraca(origem, resultado) {
    candidato = null;
    candidatoContagem = 0;
    tentativasEstabilidade = 0;
    if (tentativa < REL_MAX_TENTATIVAS) {
      state.relacionamento.fase = "aguardando";
      // Nunca depende só de mutação real: um cabeçalho incompleto pode parar
      // de mutar antes de ter evidência suficiente. Mesmo orçamento de tempo
      // do comportamento anterior (REL_ESPERA_MAX_MS / REL_MAX_TENTATIVAS).
      agendar(() => rodar("retry-inicial"), REL_ESPERA_MAX_MS / REL_MAX_TENTATIVAS);
      return;
    }
    state.relacionamento.fase = "indeterminado";
    state.relacionamento.mensagem =
      "Perfil não pôde ser classificado com segurança — CRM não alterado.";
    logDiag(
      "RELACIONAMENTO",
      "indeterminado apos a rajada inicial — observação continua em segundo plano",
      {
        url: state.currentUrl,
        detectorVersion: REL_DETECTOR_VERSION,
        origem,
        resultado,
      },
    );
    renderPanel();
    iniciarPollFallback();
  }

  function processarConfirmado(origem, resultado) {
    if (candidato && candidato.estado === resultado.estado) candidatoContagem++;
    else {
      candidato = resultado;
      candidatoContagem = 1;
    }

    if (candidatoContagem < REL_ESTABILIDADE_MIN_LEITURAS) {
      tentativasEstabilidade++;
      if (tentativasEstabilidade >= REL_ESTABILIDADE_MAX_TENTATIVAS) {
        // Evidência oscilando entre classificações diferentes (rerender em
        // andamento) — nunca decide no impulso, prefere indeterminado a um
        // status errado ("Desconhecido é melhor que status errado").
        state.relacionamento.fase = "indeterminado";
        state.relacionamento.mensagem =
          "Perfil não pôde ser classificado com segurança — CRM não alterado.";
        logDiag("RELACIONAMENTO", "instavel — evidencia oscilando entre estados confirmados", {
          url: state.currentUrl,
          detectorVersion: REL_DETECTOR_VERSION,
          origem,
          resultado,
        });
        renderPanel();
        candidato = null;
        candidatoContagem = 0;
        tentativasEstabilidade = 0;
        iniciarPollFallback();
        return;
      }
      state.relacionamento.fase = "aguardando";
      agendar(() => rodar("confirmacao"), REL_CONFIRMACAO_DELAY_MS);
      return;
    }

    tentativasEstabilidade = 0;
    state.relacionamento.fase = "confirmado";
    logDiag("RELACIONAMENTO", "estavel", {
      url: state.currentUrl,
      detectorVersion: REL_DETECTOR_VERSION,
      origem,
      estado: resultado.estado,
      evidencias: resultado.evidencias,
      confirmacoes: candidatoContagem,
    });

    if (resultado.estado === ultimoEstadoSincronizado) {
      // Já em dia — NO-OP, mas continua observando (nunca desliga só porque
      // esta leitura não mudou nada; o próximo evento real pode mudar).
      candidato = null;
      candidatoContagem = 0;
      renderPanel();
      return;
    }

    despacharSincronizacao(origem, resultado);
  }

  /**
   * Único ponto de disparo de SYNC_RELATIONSHIP_OBSERVATION — nunca duas
   * chamadas em voo ao mesmo tempo para este ciclo/contato. Se uma leitura
   * estável nova chegar enquanto a anterior ainda não voltou, fica só a mais
   * recente (`reavaliarAoTerminar`), processada assim que a atual terminar.
   */
  function despacharSincronizacao(origem, resultado) {
    if (sincronizacaoEmVoo) {
      reavaliarAoTerminar = { origem, resultado };
      return;
    }
    sincronizacaoEmVoo = true;
    sincronizarRelacionamentoObservado(contatoAtual, resultado, minhaGeracao).then((atualizado) => {
      sincronizacaoEmVoo = false;
      if (!ativo()) return;
      ultimoEstadoSincronizado = resultado.estado;
      candidato = null;
      candidatoContagem = 0;
      if (atualizado) contatoAtual = atualizado;
      // Só encerra quando o status deixou de ser elegível DE VERDADE (ex.:
      // acabou de confirmar "Conectado") — "Convite enviado" continua
      // elegível para um futuro aceite observado na mesma aba.
      if (!atualizado || !REL_STATUS_ELEGIVEIS.includes(contatoAtual.status)) {
        pararObservacaoRelacionamento();
        return;
      }
      if (reavaliarAoTerminar) {
        const pendente = reavaliarAoTerminar;
        reavaliarAoTerminar = null;
        if (pendente.resultado.estado !== ultimoEstadoSincronizado) {
          despacharSincronizacao(pendente.origem, pendente.resultado);
        }
      }
    });
  }

  function rodar(origem) {
    if (!ativo()) return;
    tentativa++;
    const resultado = detectarRelacionamentoLinkedin();
    // Reconfere DEPOIS da leitura (defensivo): a leitura em si é síncrona e
    // pura (nunca navega sozinha), mas nunca custa garantir que o resultado
    // de um perfil não seja processado em nome de outro.
    if (!ativo()) return;
    if (resultado.confianca === "CONFIRMED") processarConfirmado(origem, resultado);
    else registrarEvidenciaFraca(origem, resultado);
  }

  function rodarComDebounce() {
    agendar(() => rodar("mutation"), REL_DEBOUNCE_MS);
  }

  rodar("initial"); // tentativa imediata — o cabeçalho pode já estar pronto
  if (!ativo()) return;

  observadorRelacionamento = new MutationObserver(rodarComDebounce);
  observadorRelacionamento.observe(document.querySelector("main") || document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

/** Família convite — único universo em que um sinal de LinkedIn (conexão/
 * pendência) tem algo a dizer sobre a cadência. Espelha
 * REL_ORIGEM_VALIDA_CONVITE_ENVIADO ∪ REL_ORIGEM_VALIDA_CONECTADO
 * (linkedin-utils.js) mais o próprio "Não conectado" (origem do 1º envio). */
const REL_STATUS_ELEGIVEIS = ["Não conectado", "Convite enviado", "Não aceitou"];

// ---------------------------------------------------------------------------
// Detecção de perfil + navegação SPA do LinkedIn (sem reload completo)
// ---------------------------------------------------------------------------
function resetarEstadoParaNovoPerfil() {
  requestGeneration++;
  state.phase = "idle";
  state.message = "";
  state.errorDetail = null;
  state.extracted = null;
  state.contact = null;
  state.empresaEscolha = "";
  state.prioridadeEscolha = "Média";
  state.perdaPendente = null;
  // Nunca deixar dados de um perfil vazarem para o próximo (Seção 13 do
  // pedido — rascunho isolado por perfil): área/responsável/follow-up
  // escolhidos no formulário de cadastro do perfil ANTERIOR nunca podem
  // aparecer pré-selecionados no perfil novo.
  state.areaEscolha = "";
  state.responsavelEscolha = "";
  state.followupEscolha = "";
  // Nunca deixar a observação de um contato vazar para o próximo perfil.
  state.observacoesEditadas = null;
  state.observacoesEstado = "salvo";
  state.observacoesErro = null;
  state.observacoesNovoContato = "";
  state.ambiguousContacts = [];
  state.criterio = null;
  state.confianca = null;
  state.conflitos = [];
  state.verificadoEm = null;
  state.sincronizarPendente = false;
  state.sincronizarErro = null;
  state.verificacaoDesatualizada = false;
  state.ultimaConsultaEm = null;
  state.extractionEditadoManualmente = false;
  state.idiomaConviteEscolha = null;
  state.idiomaAbordagemEscolha = null;
  state.idiomaConviteReuniaoEscolha = null;
  state.relacionamento = { fase: "ocioso", mensagem: null };
  pararObservacaoRelacionamento();
}

function atualizarVisibilidadeBotao(ehPerfilValido) {
  const root = garantirWidget();
  root.style.display = ehPerfilValido ? "" : "none";
  if (!ehPerfilValido) setPanelOpen(false);
}

function onLocationChange() {
  // Chamado no carregamento inicial, a cada 800ms (iniciarObservacaoSpa) e em
  // popstate — nunca deixa uma exceção aqui derrubar a extensão silenciosamente
  // (ela continuaria "rodando" mas nunca mais atualizaria nada, sem nenhum sinal).
  try {
    const normalizado = normalizeLinkedinUrl(location.href);
    const mudouUrl = normalizado !== state.currentUrl;
    state.currentUrl = normalizado;
    logDiag("BOOT", "onLocationChange", { url: location.href, normalizado, mudouUrl });

    atualizarVisibilidadeBotao(Boolean(normalizado));
    if (!normalizado) return;

    if (mudouUrl) {
      resetarEstadoParaNovoPerfil();
      renderPanel();
      // Identificação automática (identity-first) — dispara sempre, com ou
      // sem o painel aberto. Substitui o antigo gate "só consulta se o
      // painel já estava aberto": o objetivo é que um contato já vinculado
      // por LinkedIn apareça pronto no instante em que o painel for aberto,
      // sem esperar nome/cargo/empresa renderizarem e sem clique manual.
      autoResolverIdentidade();
    }
  } catch (err) {
    montarPainelDeErroFatal(err);
  }
}

function iniciarObservacaoSpa() {
  let ultimaUrl = location.href;
  setInterval(() => {
    if (location.href !== ultimaUrl) {
      ultimaUrl = location.href;
      onLocationChange();
    }
  }, 800);
}

// Verificação considerada desatualizada (Seção 7 do pedido) se mais velha que
// isto ao retomar o foco da aba — evita reconsultar o Supabase a cada troca
// rápida de aba/janela, mas garante que uma ausência real (ex.: usuário foi
// cadastrar o contato em outra aba do CRM) dispare uma nova verificação.
const VERIFICACAO_DESATUALIZADA_MS = 60_000;

/** Ao retomar o foco da aba, reconsulta em segundo plano só se a última
 * verificação já estiver desatualizada — nunca substitui o conteúdo já
 * exibido por um "loading" cheio (ver consultarContatoAtual({background})). */
function onVisibilityChange() {
  if (document.visibilityState !== "visible") return;
  if (!state.panelOpen || state.busy) return;

  // Caso "acabei de logar": o usuário saiu desta aba justamente para resolver
  // sessão/configuração nas Opções. Ao voltar, reconsulta IMEDIATAMENTE, sem
  // esperar a janela de VERIFICACAO_DESATUALIZADA_MS e sem exigir um clique em
  // "Tentar novamente" — o painel se recupera sozinho. Só para erro que se
  // resolve nas Opções; erro de rede continua exigindo ação explícita, para
  // não entrar em reconsulta automática a cada troca de aba.
  if (state.phase === "error") {
    if (erroExigeAbrirOpcoes(state.errorCode)) consultarContatoAtual({ background: true });
    return;
  }

  const fasesVerificaveis = [
    "found",
    "found_by_name_company",
    "possible_match",
    "ambiguous",
    "not_found",
  ];
  if (!fasesVerificaveis.includes(state.phase)) return;
  const desatualizada =
    !state.ultimaConsultaEm || Date.now() - state.ultimaConsultaEm > VERIFICACAO_DESATUALIZADA_MS;
  if (desatualizada) consultarContatoAtual({ background: true });
}

function iniciar() {
  garantirWidget();
  onLocationChange();
  restaurarPanelOpen();
  iniciarObservacaoSpa();
  // Detecção instantânea de navegação por back/forward do navegador — o
  // polling de 800ms acima continua como rede de segurança para a navegação
  // via clique em links (LinkedIn usa pushState, que não dispara popstate).
  // Não faz sentido reescrever history.pushState/replaceState do próprio
  // LinkedIn aqui — arriscado e desnecessário, o polling já cobre esse caso.
  window.addEventListener("popstate", onLocationChange);
  // "Voltar o foco para a aba" (Seção 7) — iniciar() só roda uma vez por
  // carregamento do content script, então este listener nunca duplica.
  document.addEventListener("visibilitychange", onVisibilityChange);
}

/**
 * Ponto de entrada real do arquivo — nunca chama iniciar() diretamente sem
 * try/catch. REGRA OBRIGATÓRIA desta auditoria: uma exceção não tratada em
 * qualquer parte da inicialização (garantirWidget, onLocationChange,
 * iniciarObservacaoSpa) não pode resultar em "a extensão simplesmente não
 * aparece, sem nenhum sinal" — sempre um log no console e, se possível, um
 * aviso mínimo na própria página.
 */
/** true só quando o widget existe no documento E está de fato conectado à
 * árvore (isConnected) — nunca confunde "widgetRoot está preenchido em
 * memória" com "está de verdade visível no DOM" (mesma distinção do fix de
 * garantirWidget, ver acima). */
function estaWidgetMontado() {
  const host = document.getElementById("mineops-crm-widget");
  return Boolean(host && host.isConnected);
}

// ---------------------------------------------------------------------------
// Mensagens RECEBIDAS do background (direção contrária de enviarMensagem) —
// o service worker usa isto para confirmar que o content script está ativo
// antes de decidir se precisa reinjetar (EC_CRM_PING) e para abrir o painel
// a partir do clique no ícone da extensão (EC_CRM_OPEN_PANEL). Nunca expõe
// nada sensível na resposta.
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Defesa em profundidade (achado da auditoria de segurança): sem
  // `externally_connectable` no manifest, uma página externa já não consegue
  // alcançar este listener hoje — mas confirmar `sender.id` explicitamente
  // custa zero e protege contra uma futura mudança de manifest que abra essa
  // superfície sem que este arquivo seja revisado de novo.
  if (!sender || sender.id !== chrome.runtime.id) return undefined;
  if (!msg || typeof msg.type !== "string") return undefined;

  if (msg.type === "EC_CRM_PING") {
    const resposta = {
      ok: true,
      version: (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || null,
      widgetMounted: estaWidgetMontado(),
    };
    logDiag("BACKGROUND", "PING recebido do background", resposta);
    sendResponse(resposta);
    return undefined;
  }

  /**
   * Uma lista mudou no CRM e o background revalidou em segundo plano. Atualiza o
   * painel ABERTO sem recarregar a página — é o que faz "criei a empresa no CRM
   * e ela apareceu aqui" funcionar sem F5.
   *
   * Recarrega a lista pelo cache já atualizado do background (sem `forcar`:
   * quem descobriu a mudança foi ele, e forçar aqui geraria uma segunda
   * consulta para o mesmo dado).
   */
  if (msg.type === "LISTAS_ATUALIZADAS") {
    logDiag("BACKGROUND", "listas atualizadas no CRM", msg.chave);
    state.empresasCarregadas = false;
    state.responsaveisCarregadas = false;
    Promise.all([garantirEmpresasCarregadas(), garantirResponsaveisCarregados()])
      .then(() => {
        if (state.panelOpen) renderPanel();
      })
      .catch(() => {
        /* falha de rede aqui é degradação aceitável: a próxima abertura do
           seletor força a atualização de novo */
      });
    sendResponse({ ok: true });
    return undefined;
  }

  if (msg.type === "EC_CRM_OPEN_PANEL") {
    logDiag("PANEL", "EC_CRM_OPEN_PANEL recebido (clique no ícone da extensão)");
    garantirWidget();
    setPanelOpen(true);
    garantirEmpresasCarregadas({ forcar: true });
    garantirCrmAppUrlCarregada();
    if (state.phase === "idle") consultarContatoAtual();
    sendResponse({ ok: true });
    return undefined;
  }

  return undefined;
});

function iniciarComDiagnostico() {
  logDiag("BOOT", "iniciar(): chamando");
  try {
    iniciar();
    logDiag("BOOT", "iniciar(): concluído sem erro");
  } catch (err) {
    montarPainelDeErroFatal(err);
  }
}

if (document.readyState === "loading") {
  logDiag("BOOT", "document.readyState = loading — aguardando DOMContentLoaded");
  document.addEventListener("DOMContentLoaded", iniciarComDiagnostico);
} else {
  logDiag("BOOT", "document.readyState =", document.readyState, "— iniciando imediatamente");
  iniciarComDiagnostico();
}

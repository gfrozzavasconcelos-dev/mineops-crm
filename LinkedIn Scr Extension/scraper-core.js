// ---------------------------------------------------------------------------
// scraper-core.js — regras puras do extrator (sem chrome.*, sem rede).
//
// Carregado ANTES de content.js pelo manifest e importado por background.js via
// importScripts. Também é carregado direto pelos testes (node --test) — por isso
// nada aqui pode depender de `chrome`, e as funções que precisam de DOM recebem
// o nó/documento por parâmetro em vez de alcançar `document` global.
//
// Script clássico (sem import/export), mesma convenção de
// "LinkedIn Profile Extension/linkedin-utils.js".
// ---------------------------------------------------------------------------

/** Marcadores de que a página não é uma lista de pessoas utilizável. */
const SCR_TEXTOS_PAGINA_INVALIDA = [
  "page not found",
  "this page doesn't exist",
  "página não encontrada",
  "pagina nao encontrada",
  "no results found",
  "nenhum resultado encontrado",
  "hmm, this page",
];

/**
 * Placeholders que a v2/v3 gravavam quando não conseguiam ler o card. Nunca
 * podem virar lead: "—" era empurrado DE PROPÓSITO para todo link não casado
 * (Etapa 4 da v2), o que enchia o CSV de linhas inúteis.
 */
const SCR_NOMES_PLACEHOLDER = new Set([
  "—",
  "-",
  "--",
  "?",
  "n/a",
  "na",
  "sem nome",
  "linkedin member",
  "usuario do linkedin",
  "membro do linkedin",
]);

/**
 * Texto de interface que a heurística antiga capturava como se fosse nome,
 * porque subia um número FIXO de níveis no DOM e caía num bloco de UI.
 * Comparado sobre o nome inteiro normalizado — nunca `includes`, para não
 * descartar uma pessoa chamada "Vitória" por causa de outra palavra.
 */
const SCR_NOMES_NAO_PESSOA = new Set([
  "pessoas que voce talvez conheca",
  "pessoas que voce talvez conheca:",
  "people also viewed",
  "mais perfis para voce",
  "outras pessoas visualizaram",
  "seguir",
  "follow",
  "conectar",
  "connect",
  "mensagem",
  "message",
  "ver perfil completo",
  "cadastre-se",
  "entrar",
  "sign in",
  "join now",
  "linkedin",
  "mostrar mais resultados",
  "carregar mais",
]);

/** Linhas do card que nunca são cargo (grau de conexão, contadores, botões). */
const SCR_PREFIXOS_LIXO_CARGO = [
  "conexao de",
  "conexão de",
  "conectar",
  "connect",
  "seguir",
  "follow",
  "mensagem",
  "message",
  "enviar",
  "pendente",
  "pending",
  "ver perfil",
];
const SCR_CONTEM_LIXO_CARGO = [
  "conexao em comum",
  "conexão em comum",
  "conexoes em comum",
  "conexões em comum",
  "mutual connection",
  "seguidores",
  "followers",
  "fornece servicos",
  "fornece serviços",
  "provides services",
  "esta buscando emprego",
  "está buscando emprego",
  "open to work",
];

function scrNormalizar(texto) {
  return String(texto == null ? "" : texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function scrLimpar(texto) {
  return String(texto == null ? "" : texto)
    .replace(/\s+/g, " ")
    .trim();
}

/** Remove o "· 2º"/"• 3rd" que o LinkedIn cola no nome dentro do card. */
function scrRemoverGrauConexao(nome) {
  return scrLimpar(
    String(nome == null ? "" : nome)
      .replace(/[·•]\s*(1|2|3)\s*(º|°|o|st|nd|rd|th)?\b.*$/i, "")
      .replace(/\b(1|2|3)\s*(º|°)\s*grau\b.*$/i, ""),
  );
}

/**
 * Canoniza uma URL de perfil para `https://www.linkedin.com/in/<slug>`.
 * Devolve `{ url, slug }` ou `null` quando não é perfil de pessoa.
 *
 * Corrige de saída dois bugs das versões antigas: elas comparavam `a.href` cru,
 * então `/in/joao` e `/in/joao/` eram duas pessoas diferentes, e qualquer
 * querystring (`?trk=...`) virava parte da identidade.
 */
function scrCanonizarUrlPerfil(bruta) {
  const texto = scrLimpar(bruta);
  if (!texto) return null;
  let u;
  try {
    u = new URL(texto, "https://www.linkedin.com");
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/\/in\/([^/]+)\/?/i);
  if (!m) return null;
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* mantém o slug cru se o percent-encoding estiver corrompido */
  }
  slug = slug.trim().toLowerCase();
  if (!slug || slug === "undefined" || slug === "null") return null;
  return { url: `https://www.linkedin.com/in/${slug}`, slug };
}

/**
 * Perfil servido com URN interno do LinkedIn (`/in/ACwAAA...`) em vez de vanity
 * URL. É uma pessoa real, mas a identidade é INSTÁVEL — o mesmo perfil aparece
 * como URN numa página e como slug legível em outra, então usá-la como chave
 * geraria duplicata garantida a jusante.
 */
function scrSlugOpaco(slug) {
  if (!slug) return false;
  // SÓ o padrão real de URN do LinkedIn ("ACoAAB...", "ACwAAA...").
  //
  // A heurística anterior ("26+ caracteres e sem hífen") foi REMOVIDA por
  // falso positivo comprovado na página real: o slug
  // `leonardobertanfinancialanalyst` é vanity URL legítima de Leonardo
  // Rodriguez Bertan, tem 30 caracteres e nenhum hífen — era classificado como
  // opaco e a pessoa saía da coleta.
  return /^ac[o-z0-9][a-z0-9_-]{12,}$/i.test(slug);
}

/** Uma linha de texto do card pode ser cargo? */
function scrLinhaPodeSerCargo(linha, nomeNormalizado) {
  const bruto = scrLimpar(linha);
  if (bruto.length < 3) return false;
  const n = scrNormalizar(bruto);
  if (!n || n === nomeNormalizado) return false;
  // Grau de conexão ("· 2º", "• 3rd", "2º grau"). Sem `\b` no fim de propósito:
  // "º" não é caractere de palavra, então `\b` NUNCA casaria depois dele e a
  // linha "· 2º" passava como cargo (bug pego por este próprio teste).
  if (/^[·•\s]*[123]\s*(º|°|o|a|st|nd|rd|th)?\s*(grau|degree)?[·•\s]*$/i.test(bruto)) return false;
  if (/^[·•]?\s*[123]\s*(º|°|st|nd|rd|th)/i.test(bruto)) return false;
  if (/^\d[\d.,\s]*$/.test(bruto)) return false; // contadores puros
  if (SCR_PREFIXOS_LIXO_CARGO.some((p) => n.startsWith(p))) return false;
  if (SCR_CONTEM_LIXO_CARGO.some((p) => n.includes(p))) return false;
  return true;
}

/**
 * Escolhe o cargo entre as linhas do card.
 *
 * Melhoria de precisão sobre as versões antigas: elas pegavam "a primeira linha
 * com mais de 3 caracteres que não fosse lixo" (v2/v3) ou "a mais longa"
 * — ambas erram quando o card traz localização antes do cargo. Aqui a primeira
 * linha VÁLIDA depois do nome ganha, e a localização é descartada por heurística
 * própria (padrão "Cidade, UF" / "Cidade, País" sem indício de cargo).
 */
function scrEscolherCargo(linhas, nome) {
  const nomeN = scrNormalizar(nome);
  const candidatas = (linhas || []).filter((l) => scrLinhaPodeSerCargo(l, nomeN));
  if (!candidatas.length) return null;
  const naoLocalizacao = candidatas.filter((l) => !scrPareceLocalizacao(l));
  const escolhida = (naoLocalizacao.length ? naoLocalizacao : candidatas)[0];
  return scrLimpar(escolhida) || null;
}

/** "Belo Horizonte, Minas Gerais, Brasil" — 2+ segmentos curtos, sem verbo/cargo. */
function scrPareceLocalizacao(linha) {
  const bruto = scrLimpar(linha);
  if (!bruto.includes(",")) return false;
  const partes = bruto
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (partes.length < 2 || partes.length > 4) return false;
  if (partes.some((p) => p.length > 28)) return false;
  const n = scrNormalizar(bruto);
  const indiciosDeCargo = [
    "gerente",
    "diretor",
    "coordenador",
    "analista",
    "engenheir",
    "supervisor",
    "especialista",
    "manager",
    "director",
    "head",
    "superintendente",
    "tecnic",
    "consultor",
    "supply",
    "manutenc",
    "operac",
    "planejamento",
    "de ",
    " na ",
    " at ",
  ];
  return !indiciosDeCargo.some((i) => n.includes(i));
}

/**
 * Encontra o elemento que delimita UM card de perfil, subindo do link.
 *
 * ESTA É A CORREÇÃO CENTRAL DE PRECISÃO. As três versões antigas subiam um
 * número FIXO de 4 `parentElement` e liam `innerText` — número mágico que
 * quebra a qualquer mudança de wrapper do LinkedIn e que, quando sobe demais,
 * engole o card vizinho (misturando nome de um com cargo de outro).
 *
 * Aqui o limite é auto-calibrado: sobe enquanto o ancestral contiver APENAS
 * este perfil e para antes de passar a conter um segundo link `/in/`. Não
 * depende de nenhuma classe CSS do LinkedIn nem de contagem de níveis.
 */
function scrContarPerfisEm(elemento) {
  const slugs = new Set();
  const links =
    elemento && elemento.querySelectorAll ? elemento.querySelectorAll('a[href*="/in/"]') : [];
  for (const l of links) {
    const c = scrCanonizarUrlPerfil(l.getAttribute ? l.getAttribute("href") : l.href);
    if (c) slugs.add(c.slug);
  }
  return slugs.size;
}

/**
 * Delimita a LISTA de pessoas dentro da página.
 *
 * Por que isto é obrigatório (bug real, encontrado rodando na página da GRAF
 * INFRA CONSULTING logada): a página de empresa tem links de perfil FORA da
 * lista — o "X trabalha aqui" do cabeçalho, por exemplo. Como aquele link fica
 * isolado, a subida auto-calibrada não encontrava um segundo perfil e engolia o
 * bloco inteiro da empresa, produzindo um "contato" cujo cargo era
 * "Atividades de consultoria em gestão empresarial Rio de Janeiro, RJ...".
 *
 * Estratégias em ordem, da mais precisa à mais genérica — nunca depende só de
 * uma classe do LinkedIn:
 *   1. `div.scaffold-finite-scroll__content` (o container paginado; mesma
 *      família da classe do botão "Exibir mais resultados").
 *   2. O elemento que contém MAIS perfis que estão dentro de `<li>` — cada
 *      pessoa é um item de lista, o cabeçalho não é. Estrutural, imune a
 *      renomeação de classe e a idioma.
 *   3. `<main>`, e por último o próprio documento.
 */
function scrAcharListaDePessoas(raiz) {
  if (!raiz || !raiz.querySelector) return raiz;

  const porClasse = raiz.querySelector("div.scaffold-finite-scroll__content");
  if (porClasse && scrContarPerfisEm(porClasse) > 0) return porClasse;

  // Ancestral comum dos perfis que estão em <li>: sobe do primeiro `li` até
  // achar o elemento que contém o maior número de perfis-em-li.
  const ancoras = raiz.querySelectorAll ? raiz.querySelectorAll('a[href*="/in/"]') : [];
  let melhorEl = null;
  let melhorQtd = 0;
  for (const a of ancoras) {
    if (!a.closest) continue;
    const li = a.closest("li");
    if (!li) continue;
    let atual = li.parentElement;
    for (let i = 0; i < 4 && atual; i++) {
      const qtd = scrContarPerfisEm(atual);
      if (qtd > melhorQtd) {
        melhorQtd = qtd;
        melhorEl = atual;
      }
      atual = atual.parentElement;
    }
  }
  if (melhorEl) return melhorEl;

  const main = raiz.querySelector("main");
  if (main && scrContarPerfisEm(main) > 0) return main;
  return raiz;
}

function scrEncontrarCartao(ancora, maxNiveis) {
  if (!ancora) return null;

  // Cada pessoa é um <li> na lista — quando o `li` contém exatamente este
  // perfil, ele É o card, sem precisar adivinhar níveis. Só cai na subida
  // auto-calibrada quando não há `li` (layout diferente/futuro).
  if (ancora.closest) {
    const li = ancora.closest("li");
    if (li && scrContarPerfisEm(li) === 1) return li;
  }

  const teto = typeof maxNiveis === "number" ? maxNiveis : 8;
  let atual = ancora;
  let melhor = ancora;
  for (let i = 0; i < teto; i++) {
    const pai = atual.parentElement;
    if (!pai) break;
    const links = pai.querySelectorAll ? pai.querySelectorAll('a[href*="/in/"]') : [];
    const slugs = new Set();
    for (const l of links) {
      const c = scrCanonizarUrlPerfil(l.getAttribute ? l.getAttribute("href") : l.href);
      if (c) slugs.add(c.slug);
    }
    // Passou a conter outra pessoa: o card era o nível anterior.
    if (slugs.size > 1) break;
    melhor = pai;
    atual = pai;
  }
  return melhor;
}

/** Quebra o texto de um card em linhas limpas e sem duplicatas consecutivas. */
function scrLinhasDoCartao(cartao) {
  const texto = cartao && typeof cartao.innerText === "string" ? cartao.innerText : "";
  const linhas = texto
    .split("\n")
    .map((l) => scrLimpar(l))
    .filter((l) => l.length > 0);
  const saida = [];
  for (const l of linhas) {
    if (!saida.length || scrNormalizar(saida[saida.length - 1]) !== scrNormalizar(l)) saida.push(l);
  }
  return saida;
}

/**
 * Textos que NUNCA são nome de pessoa, comparados por prefixo (o conteúdo
 * depois varia). "Fornece serviços - Suporte administrativo, Suporte técnico"
 * foi capturado como NOME em 3 cards na página real, num instante em que o selo
 * de serviços já havia renderizado e o nome ainda não.
 */
const SCR_PREFIXOS_NAO_NOME = [
  "fornece servicos",
  "fornece serviços",
  "provides services",
  "assinou para receber",
  "esta buscando emprego",
  "está buscando emprego",
  "open to work",
];

function scrPareceNaoSerNome(texto) {
  const n = scrNormalizar(texto);
  if (!n) return true;
  return SCR_PREFIXOS_NAO_NOME.some((p) => n.startsWith(scrNormalizar(p)));
}

/**
 * Nome da pessoa no card, por estratégias em ordem de confiabilidade.
 *
 * A estratégia 1 vem de medição na página real: 35/35 cards têm
 * `.artdeco-entity-lockup__title` com o nome, e ZERO divergência em relação à
 * primeira linha do card. É uma fonte dedicada — muito melhor que adivinhar
 * pela ordem das linhas, que falha enquanto o card ainda está montando.
 * As estratégias 2 e 3 existem para o dia em que o LinkedIn renomear a classe.
 */
function scrNomeDoCartao(cartao, ancora, linhas) {
  const tentativas = [];
  if (cartao && cartao.querySelector) {
    const t = cartao.querySelector(".artdeco-entity-lockup__title");
    if (t) tentativas.push(t.innerText);
  }
  if (ancora) tentativas.push(ancora.innerText || ancora.textContent || "");
  for (const l of linhas || []) tentativas.push(l);

  for (const bruto of tentativas) {
    const nome = scrRemoverGrauConexao(bruto);
    if (!nome) continue;
    if (scrPareceNaoSerNome(nome)) continue;
    if (SCR_NOMES_NAO_PESSOA.has(scrNormalizar(nome))) continue;
    return nome;
  }
  return "";
}

/**
 * Cargo/headline no card. Mesma lógica: fonte dedicada primeiro
 * (`.artdeco-entity-lockup__subtitle`, presente em 35/35 na medição real),
 * heurística de linhas como reserva.
 */
function scrCargoDoCartao(cartao, linhas, nome) {
  if (cartao && cartao.querySelector) {
    const s = cartao.querySelector(".artdeco-entity-lockup__subtitle");
    const texto = s ? scrLimpar(s.innerText) : "";
    if (texto && !scrPareceNaoSerNome(texto)) return texto;
  }
  return scrEscolherCargo(linhas, nome);
}

/**
 * Quantos cards da lista já têm nome resolvível.
 *
 * É o sinal CORRETO de "pronto para extrair". Contar só links de perfil não
 * basta: medido na página real, o card existe com a âncora antes de o nome
 * renderizar, e extrair nessa janela produzia perdas por SEM_NOME que variavam
 * de 3 a 6 entre execuções — dado sumindo em silêncio, sem nenhum bug de
 * lógica. Enquanto `prontos < total`, ainda há card montando.
 */
function scrContarCartoesProntos(raiz) {
  const escopo = scrAcharListaDePessoas(raiz);
  const ancoras =
    escopo && escopo.querySelectorAll ? escopo.querySelectorAll('a[href*="/in/"]') : [];
  const vistos = new Set();
  let total = 0;
  let prontos = 0;
  for (const a of ancoras) {
    const c = scrCanonizarUrlPerfil(a.getAttribute ? a.getAttribute("href") : a.href);
    if (!c || vistos.has(c.slug)) continue;
    vistos.add(c.slug);
    total++;
    const cartao = scrEncontrarCartao(a);
    if (scrNomeDoCartao(cartao, a, scrLinhasDoCartao(cartao))) prontos++;
  }
  return { total, prontos };
}

/** Motivos de rejeição — sempre explícitos, nunca descarte silencioso. */
const SCR_MOTIVOS = {
  URL_INVALIDA: "URL não é de perfil de pessoa",
  SLUG_OPACO: "perfil sem URL legível (URN interno) — identidade instável",
  SEM_NOME: "card sem nome legível",
  NOME_PLACEHOLDER: "nome é placeholder do extrator, não uma pessoa",
  NOME_NAO_PESSOA: "texto de interface capturado no lugar do nome",
  FORA_DA_LISTA: "link de perfil fora da lista de pessoas (cabeçalho/navegação)",
};

/**
 * Avalia um card já extraído. Retorna `{ ok:true, perfil }` ou
 * `{ ok:false, motivo, detalhe }`.
 */
function scrAvaliarPerfil(bruto) {
  const canon = scrCanonizarUrlPerfil(bruto && bruto.link);
  if (!canon)
    return { ok: false, motivo: "URL_INVALIDA", detalhe: SCR_MOTIVOS.URL_INVALIDA, bruto };
  // Perfil com URN interno NÃO é descartado — é MARCADO.
  //
  // Antes isto rejeitava a pessoa. Medido na página real da GRAF: 4 de 35
  // perfis (11%) caíam aqui, TODOS pessoas reais com nome e cargo (ex.: "João
  // Victor Bertoli Barbosa", "Daniela Rosas Gola"). Perder lead é pior do que
  // arriscar uma duplicata — e a importação do CRM ainda passa pelo resolvedor
  // de 4 níveis. A URL do URN funciona como link normalmente.
  const identidadeInstavel = scrSlugOpaco(canon.slug);

  const nome = scrRemoverGrauConexao(bruto && bruto.nome);
  if (!nome) return { ok: false, motivo: "SEM_NOME", detalhe: SCR_MOTIVOS.SEM_NOME, bruto };
  const nomeN = scrNormalizar(nome);
  if (SCR_NOMES_PLACEHOLDER.has(nomeN)) {
    return { ok: false, motivo: "NOME_PLACEHOLDER", detalhe: SCR_MOTIVOS.NOME_PLACEHOLDER, bruto };
  }
  if (SCR_NOMES_NAO_PESSOA.has(nomeN)) {
    return { ok: false, motivo: "NOME_NAO_PESSOA", detalhe: SCR_MOTIVOS.NOME_NAO_PESSOA, bruto };
  }
  const cargoLimpo = scrLimpar(bruto && bruto.cargo);
  const cargo =
    cargoLimpo && !SCR_NOMES_PLACEHOLDER.has(scrNormalizar(cargoLimpo)) ? cargoLimpo : null;
  return {
    ok: true,
    perfil: {
      nome,
      cargo,
      link: canon.url,
      slug: canon.slug,
      empresa: scrLimpar(bruto && bruto.empresa) || null,
      empresaUrl: scrLimpar(bruto && bruto.empresaUrl) || null,
      // Perfil sem vanity URL: a pessoa entra normalmente, mas a coluna avisa
      // que a identidade pode duplicar numa coleta futura.
      identidadeInstavel,
    },
  };
}

/**
 * Extrai todos os perfis de um documento/raiz. Recebe a raiz por parâmetro para
 * ser testável sem DOM real.
 */
function scrExtrairPerfis(raiz, contexto) {
  const ctx = contexto || {};
  // Restringe à LISTA de pessoas: a página de empresa tem links de perfil fora
  // dela (ex.: "X trabalha aqui" no cabeçalho) que produziriam contato com
  // cargo lixo. Ver scrAcharListaDePessoas.
  const escopo = scrAcharListaDePessoas(raiz);
  const ancoras =
    escopo && escopo.querySelectorAll ? escopo.querySelectorAll('a[href*="/in/"]') : [];
  const aceitos = [];
  const rejeitados = [];
  const vistos = new Set();
  // Quando a lista foi identificada de fato (tem itens `li`), um perfil fora de
  // `li` dentro dela é navegação, não pessoa.
  const escopoTemItens = Boolean(escopo && escopo.querySelector && escopo.querySelector("li"));

  for (const a of ancoras) {
    const href = a.getAttribute ? a.getAttribute("href") : a.href;
    const canon = scrCanonizarUrlPerfil(href);
    if (!canon) continue;
    if (vistos.has(canon.slug)) continue;
    if (escopoTemItens && a.closest && !a.closest("li")) {
      vistos.add(canon.slug);
      rejeitados.push({
        ok: false,
        motivo: "FORA_DA_LISTA",
        detalhe: SCR_MOTIVOS.FORA_DA_LISTA,
        bruto: { link: canon.url },
      });
      continue;
    }

    const cartao = scrEncontrarCartao(a);
    const linhas = scrLinhasDoCartao(cartao);
    const nome = scrNomeDoCartao(cartao, a, linhas);
    const cargo = scrCargoDoCartao(cartao, linhas, nome);

    const avaliado = scrAvaliarPerfil({
      nome,
      cargo,
      link: canon.url,
      empresa: ctx.empresa,
      empresaUrl: ctx.empresaUrl,
    });
    vistos.add(canon.slug);
    if (avaliado.ok) aceitos.push(avaliado.perfil);
    else rejeitados.push(avaliado);
  }
  return { aceitos, rejeitados };
}

/** Deduplica por slug canônico entre execuções/empresas. */
function scrDedupePorSlug(existentes, novos) {
  const vistos = new Set((existentes || []).map((p) => p && p.slug).filter(Boolean));
  const unicos = [];
  const duplicados = [];
  for (const p of novos || []) {
    if (!p || !p.slug) continue;
    if (vistos.has(p.slug)) {
      duplicados.push(p);
      continue;
    }
    vistos.add(p.slug);
    unicos.push(p);
  }
  return { unicos, duplicados };
}

/** Normaliza URL de empresa para a aba "Pessoas", preservando o slug. */
function scrUrlPessoasDaEmpresa(bruta) {
  const texto = scrLimpar(bruta);
  if (!texto) return null;
  let u;
  try {
    u = new URL(texto, "https://www.linkedin.com");
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(company|school|showcase)\/([^/]+)/i);
  if (!m) return null;
  // Querystring/hash descartados de propósito: a v3 fazia
  // `.../company/vale/?trk=x` + "/people/" e produzia URL inválida.
  return `https://www.linkedin.com/${m[1].toLowerCase()}/${m[2]}/people/`;
}

/**
 * Extrai o slug da empresa de uma URL (`/company/<slug>/...`) — usado para
 * confirmar que a página ainda é a que pedimos.
 */
function scrSlugEmpresaDaUrl(bruta) {
  const m = scrLimpar(bruta).match(/\/(?:company|school|showcase)\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
}

/**
 * A página continua sendo a da empresa esperada?
 *
 * CRÍTICO para integridade: observado ao vivo que a SPA do LinkedIn navega por
 * conta própria (durante um teste, a aba saiu de `graf-infra-consulting` para
 * `globaltalentconsulting`). Sem esta checagem, perfis de OUTRA empresa seriam
 * gravados com o nome da empresa que estávamos coletando — dado errado no CRM,
 * em silêncio. Na dúvida, retorna false: é melhor falhar a empresa e registrar
 * do que atribuir pessoas erradas.
 */
function scrMesmaEmpresa(urlEsperada, urlAtual) {
  const esperado = scrSlugEmpresaDaUrl(urlEsperada);
  const atual = scrSlugEmpresaDaUrl(urlAtual);
  if (!esperado) return true; // sem referência não há o que comparar
  return Boolean(atual) && atual === esperado;
}

/**
 * Monta a URL da aba "Pessoas" JÁ FILTRADA pela keyword.
 *
 * `?keywords=<termo>` é o parâmetro que a própria página de Pessoas usa. Medido
 * na página real da GRAF, com sessão logada:
 *   - sem filtro           -> 35 perfis
 *   - ?keywords=engenheiro ->  9 perfis, 7 com "Engenheir*" no cargo
 *   - ?keywords=gerente    ->  9 perfis, ZERO engenheiros vazando da anterior
 *
 * Isso substitui digitar no campo de busca, e o ganho é grande:
 *   1. não espera o campo de busca aparecer (eram até 12s);
 *   2. não usa setter nativo + eventos de Enter (frágil, dependia do React);
 *   3. não espera a lista trocar depois de digitar;
 *   4. dispensa a recarga entre keywords — cada keyword é uma URL diferente,
 *      então o isolamento é por construção, não por limpar estado;
 *   5. a página já abre com menos cards, então há menos cliques em "Exibir
 *      mais resultados".
 *
 * O LinkedIn casa a keyword além do headline (cargos anteriores, competências),
 * então o resultado é MAIS abrangente que filtrar por cargo visível — bom para
 * não perder lead.
 */
function scrUrlPessoasComKeyword(urlEmpresa, keyword) {
  const base = scrUrlPessoasDaEmpresa(urlEmpresa);
  if (!base) return null;
  const termo = scrLimpar(keyword);
  if (!termo) return base;
  return `${base}?keywords=${encodeURIComponent(termo)}`;
}

/**
 * A URL atual carrega esta keyword? É como o coletor confirma que o filtro foi
 * aplicado sem ter digitado nada — nunca assume, sempre verifica.
 */
function scrUrlTemKeyword(urlAtual, keyword) {
  const termo = scrLimpar(keyword);
  if (!termo) return true; // sem keyword não há o que conferir
  try {
    const u = new URL(scrLimpar(urlAtual), "https://www.linkedin.com");
    return scrNormalizar(u.searchParams.get("keywords") || "") === scrNormalizar(termo);
  } catch {
    return false;
  }
}

/** Nome legível da empresa a partir do slug da URL. */
function scrNomeEmpresaDaUrl(bruta) {
  const texto = scrLimpar(bruta);
  const m = texto.match(/\/(?:company|school|showcase)\/([^/?#]+)/i);
  if (!m) return null;
  return decodeURIComponent(m[1]).replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

/** A página carregada é utilizável? Detecta login/authwall/404/corpo vazio. */
function scrValidarPagina({ url, texto }) {
  const u = scrLimpar(url);
  if (/\/(login|uas\/login|checkpoint)/i.test(u)) {
    return { ok: false, motivo: "LOGIN", detalhe: "Sessão do LinkedIn expirada — faça login." };
  }
  if (/authwall/i.test(u)) {
    return { ok: false, motivo: "AUTHWALL", detalhe: "LinkedIn exigiu login (authwall)." };
  }
  const corpo = String(texto || "");
  if (corpo.length < 500) {
    return { ok: false, motivo: "PAGINA_VAZIA", detalhe: "Página não renderizou conteúdo." };
  }
  const n = scrNormalizar(corpo.slice(0, 4000));
  const achado = SCR_TEXTOS_PAGINA_INVALIDA.find((t) => n.includes(scrNormalizar(t)));
  if (achado) {
    return { ok: false, motivo: "PAGINA_INVALIDA", detalhe: `Página indisponível ("${achado}").` };
  }
  return { ok: true };
}

/** Escapa um campo para CSV (RFC 4180). */
/**
 * Nome REAL da empresa, lido do título da página.
 *
 * O nome derivado do slug da URL sai em minúsculas e sem acento
 * ("norac foods", "minax construcoes e mineracao"). Isso não atrapalha o
 * casamento na importação (o CRM compara por chave normalizada), mas quando a
 * empresa ainda NÃO existe o CRM a cria com o nome como veio no CSV — e ficaria
 * cadastrada em caixa baixa e sem acento.
 *
 * Formato do título: "(3) NORAC FOODS: pessoas | LinkedIn". Devolve null quando
 * não dá para ter certeza — aí o chamador fica com o nome do slug.
 */
function scrNomeEmpresaDoTitulo(titulo) {
  let t = String(titulo == null ? "" : titulo).trim();
  if (!t) return null;
  t = t.replace(/^\(\d+\)\s*/, ""); // contador de notificações
  t = t.replace(/\s*\|\s*LinkedIn\s*$/i, "");
  // Sufixo da aba ("pessoas", "people", "personas"): sempre depois do ÚLTIMO
  // ":", então cortar ali preserva nome de empresa que contenha ":".
  const corte = t.lastIndexOf(":");
  if (corte > 0) t = t.slice(0, corte);
  t = scrLimpar(t);
  if (!t || t.length > 100) return null;
  if (/^linkedin$/i.test(t)) return null;
  return t;
}

// ---------------------------------------------------------------------------
// PROVA DE FIM DE LISTA
//
// Regra única de "já carregamos todos os funcionários", isolada aqui como
// função PURA porque é a decisão mais cara de errar da extensão: errar para o
// lado otimista faz a coleta pular para a próxima keyword com metade das
// pessoas, sem erro nenhum aparecendo.
//
// Fim de lista SÓ é declarado quando, em N checagens SEGUIDAS:
//   1. o botão "Exibir mais resultados" NÃO está presente;
//   2. já existe perfil na página (senão a página só não montou ainda);
//   3. a contagem de perfis NÃO cresceu desde a checagem anterior.
//
// A condição 3 é a que faltava. Sem ela, o intervalo em que o primeiro lote
// ainda está chegando (já tem perfil, o botão ainda não renderizou) passava por
// "lista esgotada". Qualquer crescimento ZERA o contador: enquanto a lista
// cresce, ausência de botão não prova nada.
// ---------------------------------------------------------------------------

/** Estado inicial da prova. `alvo` = checagens limpas seguidas exigidas. */
function scrNovaProvaFimDeLista(alvo) {
  return {
    alvo: Math.max(1, Number(alvo) || 1),
    confirmacoes: 0,
    maiorContagem: 0,
    // A PRIMEIRA observação só estabelece a linha de base. Sem isto ela sempre
    // contaria como "cresceu" (o pico começa em zero) e gastaria uma
    // confirmação à toa a cada rodada.
    primeira: true,
    cresceu: false,
    fim: false,
    motivo: "INICIO",
  };
}

/** Aplica uma observação (botão presente? quantos perfis?) e devolve o novo estado. */
function scrAvaliarProvaFimDeLista(estado, observacao) {
  const e = { ...estado };
  const contagem = Number((observacao && observacao.contagem) || 0);
  const temBotao = Boolean(observacao && observacao.temBotao);

  e.cresceu = !e.primeira && contagem > e.maiorContagem;
  if (contagem > e.maiorContagem) e.maiorContagem = contagem;
  e.primeira = false;

  if (temBotao) {
    e.confirmacoes = 0;
    e.fim = false;
    e.motivo = "BOTAO_PRESENTE";
    return e;
  }
  if (contagem <= 0) {
    e.confirmacoes = 0;
    e.fim = false;
    e.motivo = "SEM_PERFIL";
    return e;
  }
  if (e.cresceu) {
    // Lista ainda chegando: "sem botão" agora não prova nada.
    e.confirmacoes = 0;
    e.fim = false;
    e.motivo = "LISTA_CRESCENDO";
    return e;
  }
  e.confirmacoes += 1;
  e.fim = e.confirmacoes >= e.alvo;
  e.motivo = e.fim ? "SEM_BOTAO" : "CONFIRMANDO";
  return e;
}

/**
 * Nome REAL da empresa: DOM primeiro, título como reserva.
 *
 * Medido na página real: quando a extração acontece, `document.title` ainda é
 * só "LinkedIn" (a SPA atualiza o título depois), enquanto o cabeçalho já está
 * montado. Por isso a ordem é DOM → título, e não o contrário.
 */
const SCR_SELETORES_NOME_EMPRESA = [".org-top-card-summary__title", "main h1", "h1"];

function scrNomeEmpresaDaPagina(raiz, titulo) {
  for (const seletor of SCR_SELETORES_NOME_EMPRESA) {
    let el = null;
    try {
      el = raiz && raiz.querySelector ? raiz.querySelector(seletor) : null;
    } catch {
      el = null;
    }
    if (!el) continue;
    const texto = scrLimpar(el.innerText || el.textContent || "");
    if (texto && texto.length <= 100) return texto;
  }
  return scrNomeEmpresaDoTitulo(titulo);
}

function scrCampoCsv(valor) {
  const texto = valor == null ? "" : String(valor);
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/**
 * Cabeçalho do CSV — ORDEM E NOMES EXATOS exigidos pelo CRM.
 *
 * Especificação do usuário, literal: não renomear, não reordenar, não incluir
 * "Observações". Qualquer alteração aqui quebra a importação.
 *
 * As colunas de auditoria do filtro (resultado, termos, motivo) NÃO entram aqui
 * de propósito — elas não fazem parte do formato do CRM. Ficam no CSV de
 * descartes e no texto de copiar/colar, onde servem para conferência.
 */
const SCR_CSV_CABECALHO = [
  "index",
  "Nome",
  "Empresa",
  "Cargo",
  "Área",
  "Senioridade",
  "LinkedIn",
  "Email",
  "Telefone",
  "Status abordagem",
  "Prioridade",
  "Canal",
  "Canais de conversa",
  "Fonte",
  "Serviço/Produto",
];

/** Valores fixos exigidos pela especificação. */
const SCR_PRIORIDADE_PADRAO = "Média";
const SCR_SERVICO_PRODUTO_PADRAO = "SIMUL8";

/** Status inicial oficial do CRM para contato novo — nunca inventar outro. */
const SCR_STATUS_INICIAL = "Não abordado";

/**
 * CSV de leads pronto para a importação do CRM — UMA tabela só, com BOM (abre
 * correto no Excel pt-BR). A v3 gravava duas tabelas no mesmo arquivo separadas
 * por linhas `=== LEADS ===` / `=== EMPRESAS COM ERRO ===`, o que impede
 * importar o arquivo direto como tabela.
 */
function scrGerarCsvLeads(perfis) {
  const linhas = (perfis || []).map((p, i) =>
    [
      // index sequencial, começando em 1
      i + 1,
      p.nome,
      p.empresa,
      // Cargo ORIGINAL, nunca o normalizado.
      p.cargo,
      // Área e Senioridade vêm de crmEnriquecerLote (regra-crm.js), que é o
      // espelho gerado da régua oficial do CRM — a equivalência é provada em
      // src/lib/crm/simul8ScrSync.test.ts. Ficam vazias quando o perfil não foi
      // enriquecido (ex.: CSV remontado de um estado antigo), respeitando a
      // regra de preservar vazio o que não tem informação; nesse caso o CRM
      // deduz sozinho na importação e chega ao mesmo resultado.
      p.area || "",
      p.senioridade || "",
      // URL já canonizada (sem querystring, sem barra final, minúscula).
      p.link,
      "", // Email — não coletado desta página
      "", // Telefone — não coletado desta página
      SCR_STATUS_INICIAL,
      SCR_PRIORIDADE_PADRAO,
      "", // Canal
      "", // Canais de conversa
      "", // Fonte
      SCR_SERVICO_PRODUTO_PADRAO,
    ]
      .map(scrCampoCsv)
      .join(","),
  );
  // BOM para o Excel pt-BR abrir o UTF-8 corretamente.
  return "﻿" + [SCR_CSV_CABECALHO.join(","), ...linhas].join("\r\n") + "\r\n";
}

/**
 * Versão de CONFERÊNCIA, separada por TAB — é o formato que cola direto em
 * colunas no Excel/Google Sheets a partir da área de transferência (CSV colado
 * como texto cai todo numa coluna só).
 *
 * Vai além do CSV de propósito: traz o cargo normalizado, o veredito do filtro,
 * os termos que bateram e o motivo. É aqui que se audita "por que este lead
 * entrou/ficou de fora" sem poluir o arquivo de importação do CRM.
 */
const SCR_COPIAR_CABECALHO = [
  "Nome",
  "Cargo",
  "Cargo normalizado",
  "Área",
  "Senioridade",
  "Empresa",
  "LinkedIn",
  "Status abordagem",
  "Filtro SIMUL8",
  "Termos",
  "Motivo",
  "Keyword",
];

function scrGerarTextoParaCopiar(perfis) {
  const linhas = (perfis || []).map((p) => {
    const f = p.filtro || {};
    const termos = [...(f.inclusao || []), ...(f.exclusao || [])].join("; ");
    return [
      p.nome,
      p.cargo,
      f.cargoNormalizado,
      p.area,
      p.senioridade,
      p.empresa,
      p.link,
      SCR_STATUS_INICIAL,
      f.resultado,
      termos,
      f.motivo,
      p.keyword,
    ]
      .map((v) =>
        String(v == null ? "" : v)
          .replace(/[\t\r\n]+/g, " ")
          .trim(),
      )
      .join("\t");
  });
  return [SCR_COPIAR_CABECALHO.join("\t"), ...linhas].join("\n");
}

/**
 * Interpreta o campo de keywords: aceita vírgula, ponto e vírgula ou linha nova,
 * remove duplicatas (ignorando acento/caixa) e preserva a ordem digitada — a
 * ordem importa porque é a ordem em que as raspagens acontecem.
 * Lista vazia significa "sem filtro" (raspa todos os funcionários), e é
 * representada como [""] para que a fila tenha exatamente uma passada.
 */
function scrParsearKeywords(texto) {
  const brutas = String(texto == null ? "" : texto)
    .split(/[,;\n]+/)
    .map((k) => scrLimpar(k))
    .filter(Boolean);
  const vistas = new Set();
  const saida = [];
  for (const k of brutas) {
    const chave = scrNormalizar(k);
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    saida.push(k);
  }
  return saida.length ? saida : [""];
}

/** CSV separado de falhas/rejeições — auditoria, nunca descarte silencioso. */
function scrGerarCsvDescartes(itens) {
  const cabecalho = ["Tipo", "Empresa/URL", "Motivo", "Detalhe", "Quando"];
  const linhas = (itens || []).map((i) =>
    [i.tipo, i.referencia, i.motivo, i.detalhe, i.quando].map(scrCampoCsv).join(","),
  );
  return "﻿" + [cabecalho.join(","), ...linhas].join("\r\n") + "\r\n";
}

// Export para os testes (node) sem afetar o carregamento como script clássico
// no content script/service worker.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    scrNormalizar,
    scrLimpar,
    scrRemoverGrauConexao,
    scrCanonizarUrlPerfil,
    scrSlugOpaco,
    scrLinhaPodeSerCargo,
    scrEscolherCargo,
    scrPareceLocalizacao,
    scrEncontrarCartao,
    scrNomeDoCartao,
    scrCargoDoCartao,
    scrPareceNaoSerNome,
    scrContarCartoesProntos,
    scrAcharListaDePessoas,
    scrContarPerfisEm,
    scrLinhasDoCartao,
    scrAvaliarPerfil,
    scrExtrairPerfis,
    scrDedupePorSlug,
    scrUrlPessoasDaEmpresa,
    scrUrlPessoasComKeyword,
    scrUrlTemKeyword,
    scrNomeEmpresaDaUrl,
    scrNomeEmpresaDoTitulo,
    scrNomeEmpresaDaPagina,
    scrNovaProvaFimDeLista,
    scrAvaliarProvaFimDeLista,
    scrSlugEmpresaDaUrl,
    scrMesmaEmpresa,
    scrValidarPagina,
    scrGerarCsvLeads,
    SCR_PRIORIDADE_PADRAO,
    SCR_SERVICO_PRODUTO_PADRAO,
    scrGerarCsvDescartes,
    scrGerarTextoParaCopiar,
    SCR_COPIAR_CABECALHO,
    scrParsearKeywords,
    SCR_MOTIVOS,
    SCR_CSV_CABECALHO,
    SCR_STATUS_INICIAL,
  };
}

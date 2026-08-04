// ---------------------------------------------------------------------------
// content.js — driver de DOM da coleta. Depende de scraper-core.js (carregado
// antes pelo manifest); toda regra de decisão vive lá, aqui só há interação com
// a página: rolagem, "Exibir mais", filtro por palavra-chave e espera.
//
// Diferenças em relação às versões anteriores:
//  - Antes este arquivo era INERTE (um listener de 3 linhas que não tratava
//    nada) e a coleta era uma função serializada injetada por executeScript.
//    Agora a coleta é um content script de verdade, o que permite reutilizar
//    scraper-core.js em vez de duplicar a extração (a v3 tinha runExtraction e
//    runExtractionFila quase idênticas, ~130 linhas repetidas).
//  - Kill switch de verdade, checado dentro de TODOS os loops (a variante eexxx
//    usava `while (true)` sem flag: o botão "Parar" não parava nada).
//  - Espera por conteúdo pronto (watchdog) em vez de sleep fixo.
//  - Teto de cliques sempre aplicado (a eexxx não tinha nenhum).
// ---------------------------------------------------------------------------

(() => {
  const ESTADO = { rodando: false, parar: false };

  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

  function progresso(fase, dados) {
    try {
      chrome.runtime.sendMessage({ type: "SCR_PROGRESSO", fase, ...(dados || {}) });
    } catch {
      /* popup fechado — progresso é best-effort, a coleta não depende dele */
    }
  }

  /**
   * Checagens LIMPAS seguidas exigidas para declarar fim de lista — usada tanto
   * no laço de carga quanto na reconferência final. Cada checagem custa ~1s, e
   * é o preço de não pular gente: era 4, subiu para 6 depois de a extensão ser
   * flagrada avançando de keyword com a lista pela metade.
   */
  const CONFIRMACOES_FIM = 6;

  function rolarParaFim() {
    window.scrollTo(0, document.body.scrollHeight);
    if (document.documentElement) {
      document.documentElement.scrollTop = document.documentElement.scrollHeight;
    }
    const main = document.querySelector("main");
    if (main) main.scrollTop = main.scrollHeight;
  }

  /**
   * Botão "Exibir mais resultados". Duas estratégias, em ordem: a classe interna
   * do LinkedIn (precisa quando existe) e, se ela mudar, busca pelo TEXTO do
   * botão. As versões antigas dependiam só de
   * `button.scaffold-finite-scroll__load-button` — uma renomeação parava a
   * coleta em silêncio, sem nenhum aviso ao usuário.
   */
  function acharBotaoCarregarMais() {
    const porClasse = document.querySelector("button.scaffold-finite-scroll__load-button");
    if (porClasse && !porClasse.disabled) return porClasse;
    const rotulos = [
      "exibir mais resultados",
      "mostrar mais resultados",
      "show more results",
      "carregar mais",
      "load more",
      "ver mais",
    ];
    for (const b of document.querySelectorAll("button")) {
      if (b.disabled) continue;
      const t = scrNormalizar(b.innerText || b.textContent || "");
      if (t && rotulos.some((r) => t.includes(scrNormalizar(r)))) return b;
    }
    return null;
  }

  /**
   * Rola para cima e volta ao fim. Um `scrollTo(fim)` quando já se está no fim
   * não dispara evento algum — e é o evento de interseção do sentinela que faz
   * o LinkedIn renderizar o botão "Exibir mais" e buscar o lote seguinte.
   */
  async function sacudirRolagem() {
    const altura = document.documentElement ? document.documentElement.scrollHeight : 0;
    window.scrollTo(0, Math.max(0, altura - Math.floor(window.innerHeight * 1.5)));
    await dormir(150);
    rolarParaFim();
    await dormir(150);
  }

  /**
   * Espera a contagem de perfis passar de `base`, até `minimoMs` (a espera
   * configurada) e, se preciso, até um teto generoso. Devolve a contagem final.
   *
   * Existe porque dormir um tempo fixo depois do clique e concluir na hora
   * transformava rede lenta em "lista esgotada".
   */
  async function esperarCrescer(base, minimoMs) {
    const inicio = Date.now();
    const minimo = Math.max(200, Number(minimoMs) || 0);
    const teto = Math.max(minimo, 12000);
    let atual = contarPerfisNaPagina();
    while (Date.now() - inicio < teto) {
      if (ESTADO.parar) return atual;
      atual = contarPerfisNaPagina();
      // Cresceu: só retorna depois de cumprir a espera mínima configurada, para
      // não atropelar a renderização do lote recém-chegado.
      if (atual > base && Date.now() - inicio >= minimo) return atual;
      await dormir(150);
    }
    return atual;
  }

  function contarPerfisNaPagina() {
    const slugs = new Set();
    for (const a of document.querySelectorAll('a[href*="/in/"]')) {
      const c = scrCanonizarUrlPerfil(a.getAttribute("href"));
      if (c) slugs.add(c.slug);
    }
    return slugs.size;
  }

  /**
   * Espera o conteúdo REAL aparecer, em vez de confiar num sleep fixo. O React
   * do LinkedIn monta depois do `load`: dormir 3s às vezes é pouco e quase
   * sempre é desperdício. Termina no instante em que a contagem de perfis
   * estabiliza — evita extrair no meio da montagem, com metade dos cards ainda
   * ausentes (causa de coleta silenciosamente incompleta nas versões antigas).
   */
  async function aguardarConteudo({
    timeoutMs = 30000,
    intervaloMs = 150,
    exigirEstabilidade = false,
  } = {}) {
    const limite = Date.now() + timeoutMs;
    let ultima = -1;
    let estavel = 0;
    while (Date.now() < limite) {
      if (ESTADO.parar) return { ok: false, motivo: "INTERROMPIDO" };
      const n = contarPerfisNaPagina();
      if (n > 0) {
        // Para COMEÇAR basta existir perfil: rolar/clicar já pode acontecer
        // enquanto o resto monta. Exigir estabilidade aqui custava, no mínimo,
        // 2 amostras de espera antes do primeiro clique — era a causa do
        // "demora um tempinho para começar" relatado.
        if (!exigirEstabilidade) return { ok: true, perfis: n };
        if (n === ultima) {
          estavel++;
          if (estavel >= 2) return { ok: true, perfis: n };
        } else {
          estavel = 0;
        }
        ultima = n;
      }
      await dormir(intervaloMs);
    }
    return { ok: false, motivo: "TIMEOUT_CONTEUDO" };
  }

  /**
   * Espera todo card da lista ter nome resolvível antes de extrair.
   *
   * Sai assim que `prontos === total`, ou quando o número de prontos para de
   * subir (card que nunca vai renderizar não pode travar a coleta inteira).
   * Devolve o que conseguiu, para o chamador poder registrar cobertura parcial.
   */
  async function aguardarCartoesProntos({ timeoutMs = 12000, intervaloMs = 250 } = {}) {
    const limite = Date.now() + timeoutMs;
    let melhorProntos = -1;
    let semMelhora = 0;
    let ultimo = { total: 0, prontos: 0 };
    while (Date.now() < limite) {
      if (ESTADO.parar) return ultimo;
      ultimo = scrContarCartoesProntos(document);
      if (ultimo.total > 0 && ultimo.prontos >= ultimo.total) return ultimo;
      if (ultimo.prontos > melhorProntos) {
        melhorProntos = ultimo.prontos;
        semMelhora = 0;
      } else if (++semMelhora >= 6) {
        // ~1,5s sem nenhum card novo ficar pronto: o que falta não vai vir.
        return ultimo;
      }
      await dormir(intervaloMs);
    }
    return ultimo;
  }

  /**
   * Aplica filtro por palavra-chave no campo de busca de funcionários da
   * empresa, delegando o filtro ao próprio LinkedIn — muito mais eficiente que
   * baixar a empresa inteira e filtrar depois.
   *
   * Melhoria sobre a variante eexxx, que trazia isto hardcoded como a única
   * string 'gerente' — o que descartava justamente diretor e superintendente,
   * público-alvo MAIS alto que gerente. Aqui a palavra vem por parâmetro.
   *
   * A escrita usa o setter nativo + eventos: `campo.value = x` puro não é
   * percebido pelo React, que mantém o próprio estado interno.
   */
  async function aplicarFiltroKeyword(keyword, esperaMs) {
    const alvo = scrLimpar(keyword);
    if (!alvo) return { aplicado: false, motivo: "SEM_KEYWORD" };

    const seletores = [
      "textarea.org-people__search-input",
      'textarea[placeholder*="funcionários"]',
      'textarea[placeholder*="funcionarios"]',
      'textarea[placeholder*="cargo"]',
      'textarea[placeholder*="palavra-chave"]',
      'textarea[placeholder*="employees"]',
      'input[placeholder*="funcionários"]',
      'input[placeholder*="employees"]',
    ];
    // ESPERA o campo aparecer, em vez de desistir na primeira tentativa.
    // Como a coleta agora começa sem esperar a página montar, o campo de busca
    // pode não existir ainda no primeiro instante — desistir aqui faria a coleta
    // rodar SEM filtro e o usuário receber a empresa inteira achando que filtrou.
    let campo = null;
    const limiteCampo = Date.now() + 12000;
    while (!campo && Date.now() < limiteCampo) {
      if (ESTADO.parar) return { aplicado: false, motivo: "INTERROMPIDO" };
      for (const s of seletores) {
        campo = document.querySelector(s);
        if (campo) break;
      }
      if (!campo) await dormir(200);
    }
    if (!campo) {
      // NUNCA seguir em silêncio: a eexxx só fazia console.warn e coletava a
      // empresa inteira, dando ao usuário a impressão de que o filtro pegou.
      return { aplicado: false, motivo: "CAMPO_NAO_ENCONTRADO" };
    }

    const proto =
      campo.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descritor = Object.getOwnPropertyDescriptor(proto, "value");
    campo.focus();
    if (descritor && descritor.set) descritor.set.call(campo, alvo);
    else campo.value = alvo;
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
    for (const tipo of ["keydown", "keyup"]) {
      campo.dispatchEvent(
        new KeyboardEvent(tipo, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
        }),
      );
    }

    // O filtro troca a lista inteira. Em vez de dormir um tempo fixo generoso,
    // espera a lista voltar a ter conteúdo E estabilizar — assim o resultado é
    // o da keyword, não o da lista antiga ainda na tela, e não se paga espera
    // desnecessária quando o LinkedIn responde rápido.
    const espera = typeof esperaMs === "number" && esperaMs > 0 ? esperaMs : 1200;
    await dormir(Math.min(espera, 600)); // deixa o React reagir ao Enter
    await aguardarConteudo({ timeoutMs: espera + 8000, exigirEstabilidade: true });
    return { aplicado: true };
  }

  /**
   * Carrega TODOS os funcionários daquela keyword.
   *
   * O critério de parada é PROVA DE FIM, nunca tempo nem número de cliques:
   *   (a) o botão "Exibir mais resultados" não existe mais, confirmado em
   *       várias checagens seguidas (o LinkedIn às vezes o remove e recoloca
   *       enquanto carrega um bloco), E
   *   (b) a contagem de perfis parou de crescer.
   *
   * `maxCliques` deixou de ser condição normal de parada e passou a ser um
   * limite de SEGURANÇA contra loop infinito. Quando ele é atingido, isso é
   * reportado alto (`tetoAtingido`) — coleta incompleta nunca pode passar por
   * completa.
   */
  async function carregarTodosOsCards(cfg) {
    let cliques = 0;
    let semCrescer = 0;
    let ultimaContagem = contarPerfisNaPagina();
    const teto = Math.max(1, cfg.maxCliques);
    // Prova de fim de lista: regra pura em scraper-core.js. Exige N checagens
    // seguidas SEM botão, COM perfil na página e SEM a contagem crescer.
    let prova = scrNovaProvaFimDeLista(CONFIRMACOES_FIM);
    // Quantos cliques seguidos sem NENHUM perfil novo para considerar esgotado
    // (protege contra botão que continua existindo mas não traz mais ninguém).
    const CLIQUES_SEM_CRESCER = 3;
    // Prazo para a lista APARECER. Como comecamos sem esperar a pagina montar,
    // e normal nao haver perfil nos primeiros instantes. Passado este prazo sem
    // nenhum perfil, e a empresa que nao tem lista utilizavel — reportado como
    // NENHUM_PERFIL, nunca como "lista esgotada".
    const limiteAparecer = Date.now() + 45000;

    while (cliques < teto) {
      if (ESTADO.parar) return { cliques, interrompido: true };
      rolarParaFim();
      await dormir(cfg.esperaRolagem);
      if (ESTADO.parar) return { cliques, interrompido: true };

      const botao = acharBotaoCarregarMais();
      if (botao) {
        prova = scrNovaProvaFimDeLista(CONFIRMACOES_FIM);
        try {
          botao.scrollIntoView({ block: "center" });
        } catch {
          /* elemento pode ter saído do DOM entre achar e rolar */
        }
        await dormir(120);
        if (ESTADO.parar) return { cliques, interrompido: true };
        botao.click();
        cliques++;

        // ESPERA O LOTE CHEGAR, em vez de dormir um tempo fixo e concluir.
        // Com `esperaClique` de 500ms e rede lenta, o lote seguinte demorava
        // mais que a espera: três cliques assim seguidos davam SEM_CRESCER e a
        // coleta parava com a lista pela metade. Aqui a espera termina no
        // instante em que a contagem cresce.
        const agora = await esperarCrescer(ultimaContagem, cfg.esperaClique);
        if (ESTADO.parar) return { cliques, interrompido: true };
        if (agora > ultimaContagem) {
          semCrescer = 0;
          ultimaContagem = agora;
        } else {
          semCrescer++;
        }
        progresso("carregando", { cliques, perfis: agora, keyword: cfg.keywordAtual || "" });
        if (semCrescer >= CLIQUES_SEM_CRESCER) {
          return { cliques, interrompido: false, tetoAtingido: false, motivoFim: "SEM_CRESCER" };
        }
      } else {
        const perfisAgora = contarPerfisNaPagina();

        // TRAVA CRÍTICA: "sem botão" só significa fim de lista se JÁ existe
        // perfil na página. Como a coleta começa sem esperar a página montar, o
        // botão naturalmente não existe nos primeiros instantes — sem esta
        // trava, checagens seguidas nesse intervalo declarariam "lista
        // esgotada" e a empresa sairia com ZERO contatos, sem erro nenhum.
        if (perfisAgora === 0) {
          if (Date.now() > limiteAparecer) {
            return {
              cliques,
              interrompido: false,
              tetoAtingido: false,
              motivoFim: "NENHUM_PERFIL",
            };
          }
          progresso("aguardando-lista", { cliques });
          await dormir(300);
          continue;
        }

        prova = scrAvaliarProvaFimDeLista(prova, { temBotao: false, contagem: perfisAgora });
        if (perfisAgora > ultimaContagem) ultimaContagem = perfisAgora;
        progresso("verificando-fim", {
          cliques,
          perfis: perfisAgora,
          tentativa: prova.confirmacoes,
          confirmacoes: CONFIRMACOES_FIM,
          motivo: prova.motivo,
        });
        if (prova.fim) {
          return { cliques, interrompido: false, tetoAtingido: false, motivoFim: "SEM_BOTAO" };
        }
        // Sacode a rolagem entre as checagens. Rolar de novo para um fim onde já
        // se está não gera evento nenhum, e é o evento de interseção que faz o
        // LinkedIn renderizar o botão / puxar o lote seguinte. Sem a sacudida, a
        // página podia ficar parada esperando um gatilho que nunca vinha.
        await sacudirRolagem();
        await dormir(700);
      }
    }
    return { cliques, interrompido: false, tetoAtingido: true, motivoFim: "TETO_SEGURANCA" };
  }

  /**
   * Rolagem lenta do topo ao fim para forçar a renderização por viewport dos
   * cards já carregados (lazy render). Sem isto, `innerText` de card fora da
   * viewport pode vir vazio — e a linha viraria um descarte "SEM_NOME".
   */
  async function renderizarTodos() {
    progresso("renderizando", {});
    window.scrollTo(0, 0);
    await dormir(600);
    const altura = document.documentElement.scrollHeight;
    const passos = 30;
    for (let i = 1; i <= passos; i++) {
      if (ESTADO.parar) return;
      window.scrollTo(0, Math.floor((altura / passos) * i));
      await dormir(90);
    }
    await dormir(500);
  }

  /**
   * VERIFICAÇÃO FINAL, rodada SEMPRE antes de extrair e de passar para a
   * keyword/empresa seguinte.
   *
   * Por que não basta o laço de carga: `renderizarTodos()` roda DEPOIS dele e
   * rola a página inteira de novo — e essa rolagem pode fazer o LinkedIn
   * renderizar o botão outra vez ou puxar mais gente. Sem reconferir aqui, a
   * coleta extraía o que tinha e seguia em frente.
   *
   * Só devolve `temMais: false` quando, em CONFIRMACOES_FIM checagens seguidas
   * (com sacudida de rolagem entre elas), não há botão e a contagem não cresce.
   */
  async function confirmarFimDeLista(cfg) {
    let prova = scrNovaProvaFimDeLista(CONFIRMACOES_FIM);
    let contagem = contarPerfisNaPagina();
    for (let i = 0; i < CONFIRMACOES_FIM * 3; i++) {
      if (ESTADO.parar) return { temMais: false, interrompido: true, contagem };
      await sacudirRolagem();
      await dormir(Math.max(400, cfg.esperaRolagem || 0));
      const temBotao = Boolean(acharBotaoCarregarMais());
      contagem = contarPerfisNaPagina();
      prova = scrAvaliarProvaFimDeLista(prova, { temBotao, contagem });
      progresso("confirmando-fim", {
        tentativa: prova.confirmacoes,
        confirmacoes: CONFIRMACOES_FIM,
        perfis: contagem,
        motivo: prova.motivo,
      });
      // Botão de volta ou lista crescendo: NÃO acabou — volta a carregar.
      if (temBotao) return { temMais: true, motivo: "BOTAO_REAPARECEU", contagem };
      if (prova.motivo === "LISTA_CRESCENDO") continue;
      if (prova.fim) return { temMais: false, motivo: "SEM_BOTAO", contagem };
    }
    // Esgotou as tentativas ainda vendo movimento: trata como "tem mais" para o
    // chamador dar outra rodada de carga — nunca como fim.
    return { temMais: true, motivo: "NAO_ESTABILIZOU", contagem };
  }

  /** Uma passada: aplica a keyword (se houver), carrega tudo e extrai. */
  async function passadaDeUmaKeyword(cfg, keyword) {
    let filtro = { aplicado: false, motivo: "SEM_KEYWORD" };

    // CAMINHO RÁPIDO: a keyword já veio na URL (`?keywords=`), então não há nada
    // a digitar — começa a rolar IMEDIATAMENTE.
    //
    // Isto elimina o maior atraso que restava por keyword: esperar o campo de
    // busca aparecer (era até 12s), digitar com setter nativo, disparar Enter e
    // esperar a lista trocar. Confere por `location.search` em vez de assumir:
    // se a URL não carrega a keyword esperada, cai no caminho antigo de digitar.
    if (keyword && cfg.filtroViaUrl && scrUrlTemKeyword(location.href, keyword)) {
      filtro = { aplicado: true, via: "url" };
    } else if (keyword) {
      progresso("filtrando", { keyword });
      // aplicarFiltroKeyword já espera a lista filtrada estabilizar — não
      // repetir a espera aqui (com 3 keywords × 40 empresas seriam 120 esperas
      // redundantes).
      filtro = await aplicarFiltroKeyword(keyword, cfg.esperaKeyword);
    }
    if (ESTADO.parar) return { interrompido: true };

    // CARREGA → RENDERIZA → RECONFERE, repetindo enquanto a reconferência
    // encontrar botão de volta ou lista ainda crescendo. Só sai deste laço com
    // fim de lista PROVADO (ou com um limite de segurança batido, que é
    // reportado alto, nunca silenciado).
    const MAX_RODADAS = 6;
    let carga = await carregarTodosOsCards({ ...cfg, keywordAtual: keyword });
    if (ESTADO.parar) return { interrompido: true };
    let rodadas = 1;
    let reconferencia = null;

    while (rodadas < MAX_RODADAS && !carga.interrompido && carga.motivoFim === "SEM_BOTAO") {
      await renderizarTodos();
      if (ESTADO.parar) return { interrompido: true };

      reconferencia = await confirmarFimDeLista(cfg);
      if (reconferencia.interrompido || ESTADO.parar) return { interrompido: true };
      if (!reconferencia.temMais) break;

      progresso("recarregando", {
        keyword,
        motivo: reconferencia.motivo,
        perfis: reconferencia.contagem,
      });
      const extra = await carregarTodosOsCards({ ...cfg, keywordAtual: keyword });
      carga = { ...extra, cliques: (carga.cliques || 0) + (extra.cliques || 0) };
      if (carga.interrompido || ESTADO.parar) return { interrompido: true };
      rodadas++;
    }

    // Caminhos que não passam pela prova (NENHUM_PERFIL, SEM_CRESCER,
    // TETO_SEGURANCA) ainda precisam da rolagem de renderização antes de extrair.
    if (carga.motivoFim !== "SEM_BOTAO" || !reconferencia) {
      await renderizarTodos();
      if (ESTADO.parar) return { interrompido: true };
    }

    const fimProvado = Boolean(reconferencia && !reconferencia.temMais);
    // Nunca esconder cobertura incompleta: se saímos do laço sem prova, isso
    // vira aviso no log da fila.
    if (carga.motivoFim === "SEM_BOTAO" && !fimProvado) carga.motivoFim = "FIM_NAO_PROVADO";

    // Aqui SIM exige estabilidade: extrair no meio da montagem produziria
    // cards sem texto, que virariam descartes "SEM_NOME" — perda silenciosa.
    await aguardarConteudo({ timeoutMs: 8000, exigirEstabilidade: true });
    if (ESTADO.parar) return { interrompido: true };

    // E espera TODO card ter nome resolvível. Contagem de links estável não
    // garante isso: medido na página real, o card aparece com a âncora antes do
    // nome renderizar, e a perda por SEM_NOME variava de 3 a 6 entre execuções.
    const prontidao = await aguardarCartoesProntos({ timeoutMs: 12000 });
    if (ESTADO.parar) return { interrompido: true };

    // TRAVA DE INTEGRIDADE, checada imediatamente antes de ler o DOM: a SPA do
    // LinkedIn navega por conta própria (observado ao vivo saindo de
    // graf-infra-consulting para outra empresa). Extrair aqui gravaria pessoas
    // de OUTRA empresa com o nome desta. Prefere falhar e registrar.
    if (!scrMesmaEmpresa(cfg.empresaUrl, location.href)) {
      return { paginaMudou: true, urlAtual: location.href };
    }

    progresso("extraindo", { keyword });
    // Nome REAL da empresa (com acento e caixa corretos), lido do título. O nome
    // que vem do background é derivado do slug da URL, tudo em minúsculas —
    // aceitável para casar com empresa já cadastrada, ruim para CRIAR uma nova.
    const nomeEmpresa = scrNomeEmpresaDaPagina(document, document.title) || cfg.empresa;
    const { aceitos, rejeitados } = scrExtrairPerfis(document, {
      empresa: nomeEmpresa,
      empresaUrl: cfg.empresaUrl,
    });

    return {
      interrompido: false,
      // Marca de qual keyword veio cada perfil — rastreabilidade no CSV.
      perfis: aceitos.map((p) => ({ ...p, keyword: keyword || "" })),
      rejeitados,
      meta: {
        keyword: keyword || null,
        empresaPagina: nomeEmpresa,
        cliques: carga.cliques,
        tetoAtingido: Boolean(carga.tetoAtingido),
        // Como a lista terminou: SEM_BOTAO (fim comprovado), SEM_CRESCER
        // (botão existia mas não trazia mais ninguém) ou TETO_SEGURANCA
        // (limite anti-loop atingido — coleta possivelmente incompleta).
        motivoFim: carga.motivoFim || null,
        filtroAplicado: filtro.aplicado,
        filtroMotivo: filtro.aplicado ? null : filtro.motivo,
        // Cobertura: quantos cards estavam prontos quando extraímos. Se
        // `prontos < total`, houve card que nunca renderizou o nome — reportado
        // em vez de virar perda silenciosa.
        cartoesTotal: prontidao.total,
        cartoesProntos: prontidao.prontos,
      },
    };
  }

  /**
   * Coleta desta empresa para TODAS as keywords, sem recarregar a página entre
   * elas — só o campo de busca muda. É por isso que o loop de keywords vive
   * aqui e não na fila do background: recarregar a página de cada empresa uma
   * vez por keyword triplicaria o tempo de uma lista de 3 keywords.
   *
   * Deduplica entre keywords: quem aparece em "gerente" e em "coordenador"
   * entra UMA vez, com a keyword que o encontrou primeiro.
   */
  async function coletar(config) {
    if (ESTADO.rodando) {
      return { ok: false, code: "JA_RODANDO", message: "Coleta já em andamento nesta aba." };
    }
    ESTADO.rodando = true;
    ESTADO.parar = false;

    const num = (v, padrao) => (Number(v) > 0 ? Number(v) : padrao);
    const cfg = {
      esperaRolagem: num(config?.esperaRolagem, 350),
      esperaClique: num(config?.esperaClique, 500),
      // Limite de SEGURANÇA (anti-loop), não condição normal de parada — a
      // coleta termina por prova de fim de lista. Alto de propósito: uma
      // empresa grande com ~25 perfis por clique precisa de centenas de
      // cliques para esgotar a keyword.
      maxCliques: num(config?.maxCliques, 1500),
      esperaKeyword: num(config?.esperaKeyword, 1200),
      // Espera fixa depois de a página abrir, antes de começar a rolar/clicar.
      esperaInicial: num(config?.esperaInicial, 0),
      // Quando true, a keyword já veio na URL (`?keywords=`) e não há nada a
      // digitar — o coletor confirma por location.search e começa a rolar na
      // hora. Ver o caminho rápido em passadaDeUmaKeyword.
      filtroViaUrl: Boolean(config?.filtroViaUrl),
      empresa: config?.empresa || null,
      empresaUrl: config?.empresaUrl || null,
    };
    const keywords =
      Array.isArray(config?.keywords) && config.keywords.length ? config.keywords : [""];

    try {
      // Validação TOLERANTE no início. Como a coleta começa sem esperar a página
      // montar, o `body` pode estar curto no primeiro instante — reprovar aqui
      // faria a empresa falhar com "página não renderizou" só por chegarmos
      // cedo. Login/authwall/404 continuam sendo falha IMEDIATA (esses não
      // melhoram com o tempo); só PAGINA_VAZIA ganha algumas tentativas.
      let validacao = scrValidarPagina({
        url: location.href,
        texto: (document.body && document.body.innerText) || "",
      });
      const limiteValidacao = Date.now() + 15000;
      while (!validacao.ok && validacao.motivo === "PAGINA_VAZIA" && Date.now() < limiteValidacao) {
        if (ESTADO.parar) {
          return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };
        }
        await dormir(200);
        validacao = scrValidarPagina({
          url: location.href,
          texto: (document.body && document.body.innerText) || "",
        });
      }
      if (!validacao.ok) return { ok: false, code: validacao.motivo, message: validacao.detalhe };

      // COMEÇA JÁ. `esperaInicial` é 0 por padrão, por decisão explícita do
      // usuário: ao carregar, não esperar elemento nenhum — rolar para baixo e
      // forçar "Exibir mais resultados" de imediato.
      //
      // Isso é seguro por duas travas em `carregarTodosOsCards`:
      //  - "lista esgotada" NUNCA é aceita antes de ter visto ≥1 perfil (sem
      //    isso, começar antes de a lista existir daria "acabou" com zero);
      //  - o filtro de keyword espera o campo de busca aparecer, em vez de
      //    desistir na primeira tentativa e coletar sem filtro.
      // E a integridade do dado extraído vem de `aguardarCartoesProntos`, que
      // roda no fim, imediatamente antes da extração.
      if (cfg.esperaInicial > 0) {
        progresso("aguardando-pagina", { ms: cfg.esperaInicial });
        await dormir(cfg.esperaInicial);
      }
      if (ESTADO.parar) {
        return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };
      }

      const perfis = [];
      const rejeitados = [];
      const porKeyword = [];
      for (let i = 0; i < keywords.length; i++) {
        if (ESTADO.parar) {
          return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };
        }
        progresso("keyword", { keyword: keywords[i], indice: i + 1, total: keywords.length });

        // Confere ANTES de cada keyword também: entre uma passada e a próxima a
        // SPA pode ter trocado de página.
        if (!scrMesmaEmpresa(cfg.empresaUrl, location.href)) {
          return {
            ok: false,
            code: "PAGINA_MUDOU",
            message: `A página saiu da empresa esperada antes da keyword "${keywords[i]}" (agora: ${location.href}). Nada foi atribuído à empresa errada.`,
          };
        }

        const r = await passadaDeUmaKeyword(cfg, keywords[i]);
        if (r.interrompido) {
          return { ok: false, code: "INTERROMPIDO", message: "Interrompido pelo usuário." };
        }
        if (r.paginaMudou) {
          return {
            ok: false,
            code: "PAGINA_MUDOU",
            message: `A página saiu da empresa esperada durante a keyword "${keywords[i]}" (agora: ${r.urlAtual}). Nada foi atribuído à empresa errada.`,
          };
        }
        const { unicos } = scrDedupePorSlug(perfis, r.perfis);
        perfis.push(...unicos);
        rejeitados.push(...r.rejeitados);
        porKeyword.push({ ...r.meta, encontrados: r.perfis.length, novos: unicos.length });
      }

      return {
        ok: true,
        perfis,
        rejeitados: rejeitados.map((r) => ({ motivo: r.motivo, detalhe: r.detalhe })),
        meta: {
          url: location.href,
          keywords: porKeyword,
          // Sobe para o meta EXTERNO: o background lê daqui para nomear a
          // empresa na entrega. Ficar só dentro de `keywords[]` fazia o painel
          // voltar a exibir o nome derivado do slug, em caixa baixa.
          empresaPagina: (porKeyword.find((k) => k && k.empresaPagina) || {}).empresaPagina || null,
        },
      };
    } catch (err) {
      return { ok: false, code: "ERRO_COLETA", message: String((err && err.message) || err) };
    } finally {
      ESTADO.rodando = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") return false;

    if (msg.type === "SCR_PING") {
      sendResponse({ ok: true, rodando: ESTADO.rodando, url: location.href });
      return false;
    }
    if (msg.type === "SCR_PARAR") {
      ESTADO.parar = true;
      sendResponse({ ok: true });
      return false;
    }
    if (msg.type === "SCR_COLETAR") {
      // NÃO responde nesta mensagem.
      //
      // CAUSA RAIZ de "message channel closed before a response was received":
      // uma coleta dura minutos, e manter a resposta pendente nesse tempo é
      // frágil — se o documento for substituído (navegação, redirect para login,
      // troca de rota da SPA), o content script morre, o canal fecha e a coleta
      // some sem resultado. Era o que fazia TODO passo falhar com EXCECAO.
      //
      // Padrão correto no MV3 para operação longa: confirma o recebimento na
      // hora e entrega o resultado depois, numa mensagem própria
      // (SCR_RESULTADO_COLETA), que o background escuta.
      const tokenColeta = msg.token || null;
      coletar(msg.config)
        .then((resultado) => {
          try {
            chrome.runtime.sendMessage({
              type: "SCR_RESULTADO_COLETA",
              token: tokenColeta,
              resultado,
            });
          } catch {
            /* worker fora do ar — o heartbeat da fila resolve */
          }
        })
        .catch((err) => {
          try {
            chrome.runtime.sendMessage({
              type: "SCR_RESULTADO_COLETA",
              token: tokenColeta,
              resultado: {
                ok: false,
                code: "ERRO_COLETA",
                message: String((err && err.message) || err),
              },
            });
          } catch {
            /* idem */
          }
        });
      sendResponse({ ok: true, iniciado: true, token: tokenColeta });
      return false; // resposta já enviada, síncrona
    }
    return false;
  });
})();

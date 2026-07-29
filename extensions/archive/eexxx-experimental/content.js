// ─────────────────────────────────────────────────────────────────
//  EC Projetos — Extrator LinkedIn
//  content.js — executado dentro da página da empresa no LinkedIn
//
//  REGRA: A lógica de coleta original foi preservada integralmente.
//  Os únicos ajustes foram:
//    A) return resultados mantido dentro de executarColeta()
//    B) Try/catch global com sendMessage de erro
//    C) Flag window.__ecColetando para evitar dupla execução
//    D) Listener para receber INICIAR_COLETA do background.js
//    E) aguardarPaginaPronta() — watchdog que espera o React
//       montar os elementos antes de iniciar qualquer coleta
// ─────────────────────────────────────────────────────────────────

// ── Watchdog de prontidão do DOM ─────────────────────────────────
//
// O LinkedIn usa React com hidratação lazy. O evento 'complete' do
// Chrome dispara quando o HTML chega — mas os cards e o textarea
// só existem no DOM alguns segundos depois.
//
// Esta função faz polling até encontrar ao menos UM dos dois
// sinais que indicam que a página /people/ está pronta:
//   • textarea.org-people__search-input  (campo de busca montado)
//   • a[href*="/in/"]:not([href*="miniProfile"])  (1º card visível)
//
// Só depois disso a coleta começa.
//
// Timeout máximo: 30s. Se nenhum sinal aparecer, lança erro
// para que o background registre falha e avance para a próxima.

async function aguardarPaginaPronta(timeoutMs = 30000) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const inicio = Date.now();

  console.log('[EC] ⏳ Aguardando página carregar (React)…');

  while (Date.now() - inicio < timeoutMs) {
    const temCampo = !!document.querySelector(
      'textarea.org-people__search-input, ' +
      'textarea[placeholder*="funcionários"], ' +
      'textarea[placeholder*="cargo"], ' +
      'textarea[placeholder*="palavra-chave"]'
    );
    const temCard = !!document.querySelector(
      'a[href*="/in/"]:not([href*="miniProfile"]):not([href*="/in/undefined"])'
    );

    if (temCampo || temCard) {
      console.log(`[EC] ✅ Página pronta (campo=${temCampo}, card=${temCard})`);
      // Pequena folga extra para o React terminar renders secundários
      await sleep(1500);
      return;
    }

    await sleep(500);
  }

  throw new Error('Timeout: página não carregou os elementos esperados em 30s');
}

// ── Guarda contra dupla execução na mesma aba ─────────────────────
if (typeof window.__ecListenerRegistrado === 'undefined') {
  window.__ecListenerRegistrado = true;

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type !== 'INICIAR_COLETA') return;

    // Confirma recebimento imediatamente (canal síncrono)
    sendResponse({ recebido: true });

    // Evita execuções paralelas
    if (window.__ecColetando) {
      console.warn('[EC content.js] Coleta já em andamento — ignorado.');
      return;
    }
    window.__ecColetando = true;

    // 1. Espera a página estar pronta, depois coleta
    aguardarPaginaPronta()
      .then(() => executarColeta(msg.empresaUrl))
      .then(resultados => {
        chrome.runtime.sendMessage({
          type: 'LEADS_COLETADOS',
          dados: resultados
        });
      })
      .catch(err => {
        chrome.runtime.sendMessage({
          type: 'COLETA_ERRO',
          motivo: err.message || String(err)
        });
      })
      .finally(() => {
        window.__ecColetando = false;
      });
  });
}

// ── Função principal de coleta (lógica original preservada) ───────

async function executarColeta(empresaUrl) {

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ── ETAPA 0: Pesquisa GERENTE no campo correto (TEXTAREA) ──
  console.log('🔍 Localizando campo de busca de funcionários...');

  function encontrarCampo() {
    return document.querySelector('textarea.org-people__search-input') ||
           document.querySelector('textarea[placeholder*="funcionários"]') ||
           document.querySelector('textarea[placeholder*="cargo"]') ||
           document.querySelector('textarea[placeholder*="palavra-chave"]');
  }

  // Aguarda o campo aparecer (até 15s)
  const inicio = Date.now();
  let campo = null;
  while (Date.now() - inicio < 15000) {
    campo = encontrarCampo();
    if (campo) break;
    await sleep(500);
  }

  if (!campo) {
    console.warn('⚠️ Campo não encontrado. Continuando sem filtro.');
  } else {
    console.log('✅ Campo encontrado:', campo.placeholder);

    campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(800);
    campo.focus();
    await sleep(400);

    // Setter nativo — força React a reconhecer a mudança
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype, 'value'
    ).set;

    nativeSetter.call(campo, '');
    campo.dispatchEvent(new Event('input',  { bubbles: true }));
    await sleep(200);

    nativeSetter.call(campo, 'gerente');
    campo.dispatchEvent(new Event('input',  { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(400);

    // Enter para confirmar a tag
    campo.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true, cancelable: true,
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13
    }));
    campo.dispatchEvent(new KeyboardEvent('keyup', {
      bubbles: true, cancelable: true,
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13
    }));

    console.log('🔍 Busca enviada. Aguardando resultados (5s)...');
    await sleep(5000);
    console.log('▶ Iniciando scroll e coleta...');
  }

  // ── ETAPA 1: Scroll + esgotamento (código original validado) ──
  let cliques = 0;
  let semBotao = 0;
  console.log('🟡 EC Projetos — Iniciando...');

  function acharBotao() {
    return document.querySelector('button.scaffold-finite-scroll__load-button');
  }

  while (true) {
    window.scrollTo(0, document.body.scrollHeight);
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    await sleep(700);
    const botao = acharBotao();
    if (botao) {
      semBotao = 0;
      botao.scrollIntoView({ block: 'center' });
      await sleep(300);
      botao.click();
      cliques++;
      console.log(`✅ Clique ${cliques}`);
      await sleep(900);
    } else {
      semBotao++;
      console.log(`⏳ Sem botão (${semBotao}/3)`);
      if (semBotao >= 3) {
        console.log(`🟢 Concluído — ${cliques} cliques. Todos os cards carregados.`);
        break;
      }
      await sleep(2000);
    }
  }

  // ── ETAPA 2: Scroll lento para renderizar todos os cards ──
  console.log('⏬ Renderizando cards...');
  window.scrollTo(0, 0);
  await sleep(1000);
  const totalH = document.documentElement.scrollHeight;
  for (let i = 1; i <= 40; i++) {
    window.scrollTo(0, Math.floor((totalH / 40) * i));
    await sleep(100);
  }
  await sleep(800);

  // ── ETAPA 3: Coleta nome + cargo + link ──────────────────────
  console.log('📋 Coletando dados...');
  const resultados = [];
  const vistos = new Set();
  const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));

  for (const a of anchors) {
    const href = a.href.split('?')[0];
    if (!href || href.includes('miniProfile') || href.includes('/in/undefined')) continue;
    if (vistos.has(href)) continue;
    vistos.add(href);

    let container = a;
    for (let i = 0; i < 4; i++) {
      if (!container.parentElement) break;
      container = container.parentElement;
    }

    const linhas = (container.innerText || '')
      .split('\n').map(l => l.trim()).filter(l => l.length > 0);

    const nome = linhas[0] || '—';

    const ehLixo = l => {
      const ll = l.toLowerCase();
      return (
        /^·\s*[23]/.test(l)                 ||
        ll.startsWith('conexão de')          ||
        ll.startsWith('conectar')            ||
        ll.startsWith('connect')             ||
        ll.startsWith('seguir')              ||
        ll.startsWith('follow')              ||
        ll.startsWith('mensagem')            ||
        ll.startsWith('message')             ||
        ll.startsWith('enviar')              ||
        ll.startsWith('pendente')            ||
        ll.includes('conexão em comum')      ||
        ll.includes('conexões em comum')     ||
        ll.includes('seguidores')            ||
        ll.includes('fornece serviços')      ||
        ll.includes('está buscando emprego') ||
        ll === nome.toLowerCase()
      );
    };

    const cargo = linhas.find((l, i) => i > 0 && !ehLixo(l) && l.length > 3) || '—';

    if (nome && nome.length > 1 && nome !== '—') {
      resultados.push({ nome, cargo, link: href });
    }
  }

  console.log(`\n✅ ${resultados.length} perfil(is) coletado(s):\n`);
  console.log(resultados.map(r => `${r.nome} | ${r.cargo} | ${r.link}`).join('\n'));
  console.log('\n--- FIM ---');

  // AJUSTE A: envia os dados para o background.js em vez de "return"
  return resultados;
}

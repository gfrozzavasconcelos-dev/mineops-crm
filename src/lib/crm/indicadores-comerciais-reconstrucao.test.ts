// ---------------------------------------------------------------------------
// Reconstrução do módulo Indicadores Comerciais (2026-09-01) — trava as
// regras estruturais pedidas explicitamente que um teste de função pura não
// consegue provar sozinho: ONDE cada conceito pode/não pode aparecer no
// arquivo da UI. Leitura de código-fonte, não renderização.
//
// Rodar: npx tsx --test src/lib/crm/indicadores-comerciais-reconstrucao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const fonte = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "indicadores-comerciais.tsx"),
  "utf8",
);

function corpoDaFuncao(nome: string): string {
  const assinatura = `function ${nome}(`;
  const inicio = fonte.indexOf(assinatura);
  assert.notEqual(inicio, -1, `function ${nome} não encontrada`);
  // Conta chaves a partir do primeiro "{" do corpo até fechar — mais robusto
  // que procurar a próxima "function " (uma função pode conter closures).
  const inicioCorpo = fonte.indexOf("{", fonte.indexOf(")", inicio));
  let profundidade = 0;
  let i = inicioCorpo;
  for (; i < fonte.length; i++) {
    if (fonte[i] === "{") profundidade++;
    else if (fonte[i] === "}") {
      profundidade--;
      if (profundidade === 0) break;
    }
  }
  return fonte.slice(inicio, i + 1);
}

// TESTE 3 do pedido (Seção 16) — "Um contato perdido deve aparecer uma única
// vez na arquitetura de métricas correspondente. Não pode estar em Qualidade
// dos Dados."
test("TESTE 3 (PERDIDOS): 'Contatos perdidos'/contatosPerdidos NUNCA aparece dentro de AbaQualidadeDados — perda é resultado comercial, mora só em Resumo/Performance", () => {
  const corpo = corpoDaFuncao("AbaQualidadeDados");
  assert.doesNotMatch(
    corpo,
    /contatosPerdidos|status\s*===\s*"Perdido"|"Contatos perdidos"/,
    "achado um rastro de 'Contatos perdidos' dentro de Qualidade dos Dados",
  );
});

test("TESTE 3b: Follow-up pendente (Oportunidades sem follow-up / Negócios sem próxima ação) saiu de Qualidade dos Dados — é pendência de ação (Operação), não de cadastro", () => {
  const corpo = corpoDaFuncao("AbaQualidadeDados");
  assert.doesNotMatch(
    corpo,
    /oportunidadesSemFollowup|negociosSemProximaAcao|Follow-up pendente/,
    "Follow-up pendente ainda aparece em Qualidade dos Dados — deveria estar só em AbaOperacao",
  );
});

test("Follow-up pendente (Oportunidades/Negócios) mora em AbaOperacao — mesma régua exata que existia em Qualidade, só o local mudou", () => {
  const corpo = corpoDaFuncao("AbaOperacao");
  assert.match(corpo, /oportunidadesSemFollowup/);
  assert.match(corpo, /negociosSemProximaAcao/);
});

test("'Cargo incompatível com SIMUL8' continua fora de Qualidade dos Dados (correção anterior desta mesma auditoria) — fit/ICP não é qualidade cadastral", () => {
  const corpo = corpoDaFuncao("AbaQualidadeDados");
  assert.doesNotMatch(corpo, /explicarClassificacaoCargo|Cargo incompatível/);
});

// Fonte única de verdade (Seção 11/4.2) — a causa-raiz real encontrada nesta
// auditoria foi Resumo calculando sua PRÓPRIA taxa de aceite/"Convites
// enviados" (via calcularConversaoEtapa sobre só quem tem histórico), uma
// população DIFERENTE da que Performance usa (cohort completa,
// comprovada+inferida). A correção não foi escolher uma das duas fórmulas —
// foi tirar a pergunta de conversão do Resumo por completo.
test("AbaResumo nunca chama calcularConversaoEtapa/calcularFunilCompleto/calcularFunilAcumulado — taxa de aceite e funil moram só em Performance, nunca recalculados numa segunda fórmula", () => {
  const corpo = corpoDaFuncao("AbaResumo");
  assert.doesNotMatch(
    corpo,
    /calcularConversaoEtapa|calcularFunilCompleto|calcularFunilAcumulado|[Tt]axa de aceite/,
    "Resumo voltou a calcular conversão por conta própria — reabre a divergência com Performance",
  );
});

test("AbaResumo usa calcularEntradasEtapaNoPeriodo com os MESMOS argumentos (contatos, sequenciasPorContato, desde, ate) que Performance usaria para a mesma etapa — nunca uma segunda fórmula de fluxo", () => {
  const corpo = corpoDaFuncao("AbaResumo");
  const chamadas =
    corpo.match(/calcularEntradasEtapaNoPeriodo\(\s*contatos,\s*sequenciasPorContato,/g) ?? [];
  assert.ok(
    chamadas.length >= 3,
    "esperava pelo menos 3 chamadas (Conectado/Em nutrição/Em agendamento) com a assinatura padrão",
  );
});

// ---------------------------------------------------------------------------
// Auditoria de redundância informacional (2026-09-02) — "Sem próxima ação"
// (KpiRow) e "Contatos ativos sem próxima ação" (Precisa de atenção)
// representavam exatamente a mesma população (contatoAtivoSemProximaAcao),
// o mesmo valor (semProximaAcao.length) e o mesmo destino de clique
// (/contatos?view=sem-proxima-acao) — duplicado sem nenhuma dimensão nova.
// A representação única desta informação em AbaResumo passa a ser só o
// card da KpiRow.
// ---------------------------------------------------------------------------

test("AbaResumo: 'Sem próxima ação' (KpiRow) é a ÚNICA representação da população — 'Contatos ativos sem próxima ação' não aparece mais em 'Precisa de atenção'", () => {
  const corpo = corpoDaFuncao("AbaResumo");
  // `label="..."` (JSX renderizado), não qualquer menção em comentário —
  // conta só o que aparece de verdade na tela.
  const ocorrenciasLabel = corpo.match(/label="Sem próxima ação"/g) ?? [];
  assert.equal(
    ocorrenciasLabel.length,
    1,
    "'Sem próxima ação' deve aparecer como label uma única vez em AbaResumo — achou " +
      ocorrenciasLabel.length,
  );
  // Verifica o texto RENDERIZADO (<span>...</span>), não comentários — um
  // comentário explicando a remoção pode legitimamente citar o rótulo antigo.
  assert.doesNotMatch(
    corpo,
    /<span>Contatos ativos sem próxima ação<\/span>/,
    "a linha redundante de 'Precisa de atenção' voltou a existir",
  );
});

// ---------------------------------------------------------------------------
// Auditoria de redundância informacional (2026-09-03) — a seção "Precisa de
// atenção" só repetia, como lista, os MESMOS 2 números já resumidos no card
// "Pendências vencidas" da KpiRow acima (que já traz o detalhamento por tipo
// no próprio hint, "{X} follow-up + {Y} aceite"): um card-resumo e uma
// lista-resumo do mesmo problema, lado a lado na mesma aba. Regra do produto:
// um problema = um bloco principal; nenhum resumo concorrente abaixo dele.
// ---------------------------------------------------------------------------

test("AbaResumo: a seção 'Precisa de atenção' não existe mais — 'Pendências vencidas' (KpiRow, com detalhamento no hint) é o único bloco", () => {
  const corpo = corpoDaFuncao("AbaResumo");
  assert.doesNotMatch(
    corpo,
    />Precisa de atenção</,
    "a seção 'Precisa de atenção' voltou a existir — ela só repetia o card 'Pendências vencidas' acima",
  );
  assert.doesNotMatch(
    corpo,
    /<span>Verificações de aceite vencidas<\/span>/,
    "'Verificações de aceite vencidas' voltou a aparecer como linha própria fora do card 'Pendências vencidas'",
  );
  assert.doesNotMatch(
    corpo,
    /<span>Follow-ups comerciais vencidos<\/span>/,
    "'Follow-ups comerciais vencidos' voltou a aparecer como linha própria fora do card 'Pendências vencidas'",
  );
  const ocorrenciasLabel = corpo.match(/label="Pendências vencidas"/g) ?? [];
  assert.equal(
    ocorrenciasLabel.length,
    1,
    "'Pendências vencidas' deve aparecer como label uma única vez em AbaResumo — achou " +
      ocorrenciasLabel.length,
  );
  // O hint do card já traz o detalhamento por tipo — nunca um breakdown "solto".
  assert.match(
    corpo,
    /\$\{followupsVencidos\.length\} follow-up \+ \$\{verificacoesVencidas\.length\} aceite/,
  );
});

test("AbaOperacao: 'Pendências vencidas' e seu detalhamento por tipo vivem no MESMO Card — não há mais um Card separado logo abaixo repetindo os mesmos 2 números", () => {
  const corpo = corpoDaFuncao("AbaOperacao");
  const ocorrenciasLabel = corpo.match(/label="Pendências vencidas"/g) ?? [];
  assert.equal(
    ocorrenciasLabel.length,
    1,
    "'Pendências vencidas' deve aparecer uma única vez em AbaOperacao — achou " +
      ocorrenciasLabel.length,
  );
  const idxLabel = corpo.indexOf('label="Pendências vencidas"');
  const idxProximoCard = corpo.indexOf("<Card", idxLabel + 1);
  assert.notEqual(
    idxProximoCard,
    -1,
    "esperava outro <Card> depois do bloco de Pendências vencidas (Atraso mediano)",
  );
  const blocoPendencias = corpo.slice(idxLabel, idxProximoCard);
  assert.match(
    blocoPendencias,
    /Follow-ups comerciais</,
    "o detalhamento por tipo deveria estar dentro do mesmo Card do total",
  );
  assert.match(
    blocoPendencias,
    /Verificações de aceite</,
    "o detalhamento por tipo deveria estar dentro do mesmo Card do total",
  );
});

// ---------------------------------------------------------------------------
// Auditoria de redundância informacional (2026-09-03, parte 2) — Contatos/
// Oportunidades/Negócios "sem próxima ação" viviam em 2 lugares diferentes de
// AbaOperacao (o card de Contatos dentro de "Saúde operacional atual", os
// outros dois numa seção "Follow-up pendente" à parte) — o mesmo problema
// fragmentado. Centralizados numa única seção "Sem próxima ação definida",
// com exatamente 3 cards (nunca um total somando as 3 entidades diferentes).
// ---------------------------------------------------------------------------

test("AbaOperacao: a seção 'Follow-up pendente' não existe mais — foi renomeada e unificada em 'Sem próxima ação definida'", () => {
  const corpo = corpoDaFuncao("AbaOperacao");
  assert.doesNotMatch(
    corpo,
    />Follow-up pendente</,
    "a seção 'Follow-up pendente' voltou a existir com o nome antigo",
  );
  assert.match(corpo, />\s*Sem próxima ação definida\s*</);
});

test("AbaOperacao: 'Contatos ativos sem próxima ação' não aparece mais em 'Saúde operacional atual' — só existe uma vez, dentro de 'Sem próxima ação definida'", () => {
  const corpo = corpoDaFuncao("AbaOperacao");
  const idxSaude = corpo.search(/>\s*Saúde operacional atual/);
  assert.notEqual(idxSaude, -1);
  // Só até o </section> que fecha ESTE bloco — não até a próxima seção, para
  // não capturar o comentário explicativo que legitimamente cita o rótulo
  // antigo (mesmo princípio já usado nos testes de "Precisa de atenção").
  const idxFimSaude = corpo.indexOf("</section>", idxSaude);
  assert.notEqual(idxFimSaude, -1);
  const blocoSaude = corpo.slice(idxSaude, idxFimSaude);
  assert.doesNotMatch(
    blocoSaude,
    /label="[^"]*sem próxima ação[^"]*"/i,
    "'Saúde operacional atual' não deveria mais ter um Kpi de 'sem próxima ação' — essa métrica migrou para a seção dedicada",
  );
  // A label pode ter perdido a palavra "ativos" na migração (rótulo mais
  // curto), mas o CONCEITO só pode aparecer uma vez na aba inteira.
  const ocorrenciasLink = corpo.match(/search=\{\{ view: "sem-proxima-acao" \}\}/g) ?? [];
  assert.equal(
    ocorrenciasLink.length,
    1,
    "o drill-down exato de Contatos sem próxima ação (/contatos?view=sem-proxima-acao) deve aparecer uma única vez em AbaOperacao — achou " +
      ocorrenciasLink.length,
  );
});

test("AbaOperacao: 'Sem próxima ação definida' tem exatamente 3 fontes de população (Contatos/Oportunidades/Negócios) e nenhum total somando as 3", () => {
  const corpo = corpoDaFuncao("AbaOperacao");
  const idxInicio = corpo.search(/>\s*Sem próxima ação definida\s*</);
  const idxFim = corpo.indexOf("</section>", idxInicio);
  const secao = corpo.slice(idxInicio, idxFim);
  assert.match(secao, /semProximaAcao\.length/, "Contatos sem próxima ação");
  assert.match(secao, /oportunidadesSemFollowup/, "Oportunidades sem próxima ação");
  assert.match(secao, /negociosSemProximaAcao/, "Negócios sem próxima ação");
  // Nenhuma soma cruzando as 3 populações — nunca "semProximaAcao.length +
  // oportunidadesSemFollowup.length" nem variação equivalente.
  assert.doesNotMatch(
    secao,
    /semProximaAcao\.length\s*\+\s*oportunidadesSemFollowup/,
    "achado um total somando Contatos + Oportunidades — populações diferentes nunca são somadas",
  );
  assert.doesNotMatch(
    secao,
    /oportunidadesSemFollowup\.length\s*\+\s*negociosSemProximaAcao/,
    "achado um total somando Oportunidades + Negócios — populações diferentes nunca são somadas",
  );
});

// ---------------------------------------------------------------------------
// Auditoria de redundância informacional (2026-09-03, parte 3) — Duplicidades
// mostrava "Confirmados"/"Possíveis" como 4 subcontagens (Contatos × Empresas
// × nível de confiança). Para o usuário, confirmado e possível são a MESMA
// inconsistência de duplicidade — a UI principal agora mostra só uma contagem
// por entidade; o nível de confiança continua existindo internamente
// (NIVEL_POR_CLASSIFICACAO_DUPLICADO) e na tela de revisão /duplicados.
// ---------------------------------------------------------------------------

test("AbaQualidadeDados: 'Confirmados'/'Possíveis' não aparecem mais como labels de duplicidade — só 'Contatos duplicados' e 'Empresas duplicadas'", () => {
  const corpo = corpoDaFuncao("AbaQualidadeDados");
  const idxInicio = corpo.indexOf(">Duplicidades<");
  const idxFim = corpo.indexOf("</section>", idxInicio);
  const secao = corpo.slice(idxInicio, idxFim);
  assert.doesNotMatch(
    secao,
    /label="Confirmados?a?s?"/,
    "'Confirmado(a)(s)' voltou a aparecer como label de KPI",
  );
  assert.doesNotMatch(
    secao,
    /label="Possíveis"/,
    "'Possíveis' voltou a aparecer como label de KPI",
  );
  assert.match(secao, /label="Contatos duplicados"/);
  assert.match(secao, /label="Empresas duplicadas"/);
  // No máximo 2 (o placeholder "…" do estado de loading e o valor real
  // carregado usam o MESMO label, ver `contatosLoading ? <Kpi label="..."
  // value="…" /> : <Link><Kpi label="..." value={...} /></Link>`) — nunca
  // uma 3ª ocorrência, que indicaria uma subcontagem voltando a existir.
  const ocorrenciasContatos = secao.match(/label="Contatos duplicados"/g) ?? [];
  const ocorrenciasEmpresas = secao.match(/label="Empresas duplicadas"/g) ?? [];
  assert.ok(ocorrenciasContatos.length >= 1 && ocorrenciasContatos.length <= 2);
  assert.ok(ocorrenciasEmpresas.length >= 1 && ocorrenciasEmpresas.length <= 2);
});

test("AbaQualidadeDados: a contagem de duplicidades soma confirmado+possível (níveis mutuamente exclusivos, ver union-find em duplicados.ts) — nunca mostra os dois separados", () => {
  const corpo = corpoDaFuncao("AbaQualidadeDados");
  assert.match(
    corpo,
    /porNivelContatos\.confirmado\.contatosEnvolvidos\s*\+\s*porNivelContatos\.possivel\.contatosEnvolvidos/,
  );
  assert.match(
    corpo,
    /porNivelEmpresas\.confirmado\.empresasEnvolvidas\s*\+\s*porNivelEmpresas\.possivel\.empresasEnvolvidas/,
  );
});

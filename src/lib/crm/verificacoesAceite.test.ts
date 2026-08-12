// ---------------------------------------------------------------------------
// Testes da regra pura "Verificações sem aceite" — ver
// src/lib/crm/verificacoesAceite.ts. Nenhuma dependência de rede/Supabase.
//
// Régua da família CONVITE redefinida em 2026-08-11 (execução consolidada da
// frente de cadência de verificação de aceite — REGRA COMERCIAL DEFINITIVA,
// supersede a rodada de 2026-08-04): eram 2 verificações (+2 e +7, teto
// compartilhado com a família agendamento), passam a 3 (+2, +7, a 3ª
// encerra) — teto PRÓPRIO, divergente do teto da família agendamento (que
// continua em 2, sempre +7, fora do escopo desta redefinição). Os testes
// abaixo cobrem as duas famílias separadamente sempre que o teto ou o
// intervalo divergir entre elas.
//
// Rodar: npx tsx --test src/lib/crm/verificacoesAceite.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  registrarVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  reiniciarVerificacaoAceite,
  podeRegistrarVerificacaoAceite,
  montarPatchVerificacaoAceite,
  getMaxVerificacoesAceite,
  getIntervaloProximaVerificacaoAceite,
  getRotuloVerificacaoAceite,
  getRotuloVerificacaoAceiteComPrazo,
  MAX_VERIFICACOES_ACEITE_CONVITE,
  MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
} from "./verificacoesAceite";
import {
  calcularProximoFollowupPorStatus,
  getRotuloReagendarCadencia,
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  somarDias,
} from "./atividades";

const CONVITE = "Convite enviado";
const AGENDAMENTO = "Em agendamento";

test("MAX_VERIFICACOES_ACEITE_CONVITE é 3 (era 2 — regra definitiva de 2026-08-11)", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE_CONVITE, 3);
  assert.equal(getMaxVerificacoesAceite(CONVITE), 3);
  assert.equal(getMaxVerificacoesAceite("Não aceitou"), 3);
});

test("MAX_VERIFICACOES_ACEITE_AGENDAMENTO continua 2 — fora do escopo da redefinição de 2026-08-11", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE_AGENDAMENTO, 2);
  assert.equal(getMaxVerificacoesAceite(AGENDAMENTO), 2);
  assert.equal(getMaxVerificacoesAceite("Apresentação enviada"), 2);
});

// ---------------------------------------------------------------------------
// FAMÍLIA CONVITE — 1ª sem aceite +2, 2ª sem aceite +7, 3ª sem aceite encerra.
// ---------------------------------------------------------------------------

test("1ª verificação (convite): 0 -> 1, exige nova data, permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(0, CONVITE);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("2ª verificação (convite): 1 -> 2, ainda exige nova data (NÃO é mais a última — mudou com o teto 3)", () => {
  const r = registrarVerificacaoAceite(1, CONVITE);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("3ª verificação (convite): 2 -> 3, NÃO exige nova data, encerra a cadência", () => {
  const r = registrarVerificacaoAceite(2, CONVITE);
  assert.equal(r.novaContagem, 3);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("NÃO EXISTE quarta verificação (convite): já em 3, registrar de novo continua 3 e terminal", () => {
  const r = registrarVerificacaoAceite(3, CONVITE);
  assert.equal(r.novaContagem, 3);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("intervalo da próxima verificação (convite): 1ª +2 dias, 2ª +7 dias", () => {
  assert.equal(getIntervaloProximaVerificacaoAceite(CONVITE, 0), DIAS_1A_VERIFICACAO_ACEITE);
  assert.equal(getIntervaloProximaVerificacaoAceite(CONVITE, 1), DIAS_2A_VERIFICACAO_ACEITE);
  assert.equal(DIAS_1A_VERIFICACAO_ACEITE, 2);
  assert.equal(DIAS_2A_VERIFICACAO_ACEITE, 7);
});

// ---------------------------------------------------------------------------
// FAMÍLIA AGENDAMENTO — inalterada: 1ª sem aceite +7, 2ª sem aceite encerra.
// ---------------------------------------------------------------------------

test("1ª verificação (agendamento): 0 -> 1, exige nova data +7 dias", () => {
  const r = registrarVerificacaoAceite(0, AGENDAMENTO);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
  assert.equal(getIntervaloProximaVerificacaoAceite(AGENDAMENTO, 0), DIAS_CADENCIA_AGENDAMENTO);
});

test("2ª verificação (agendamento): 1 -> 2, NÃO exige nova data, encerra — continua só 2 ciclos (fora do escopo de 2026-08-11)", () => {
  const r = registrarVerificacaoAceite(1, AGENDAMENTO);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("'Apresentação enviada' (legada desde 2026-08-11) continua na família agendamento, mesmo teto/intervalo de 'Em agendamento'", () => {
  assert.equal(
    getMaxVerificacoesAceite("Apresentação enviada"),
    getMaxVerificacoesAceite(AGENDAMENTO),
  );
  assert.equal(
    getIntervaloProximaVerificacaoAceite("Apresentação enviada", 0),
    getIntervaloProximaVerificacaoAceite(AGENDAMENTO, 0),
  );
});

test("nenhuma contagem, em nenhuma família, ultrapassa o teto da própria família", () => {
  for (const status of [CONVITE, AGENDAMENTO]) {
    const max = getMaxVerificacoesAceite(status);
    for (const atual of [0, 1, 2, 3, 4, 99]) {
      const r = registrarVerificacaoAceite(atual, status);
      assert.ok(r.novaContagem <= max, `"${status}" atual=${atual} não pode passar de ${max}`);
    }
  }
});

test("dado legado acima do teto da família continua terminal, sem escrita no banco", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(3, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(4, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(2, AGENDAMENTO), true);
  assert.equal(
    registrarVerificacaoAceite(4, CONVITE).novaContagem,
    MAX_VERIFICACOES_ACEITE_CONVITE,
  );
});

test("nunca lança e nunca devolve valor inválido para entrada corrompida", () => {
  assert.equal(registrarVerificacaoAceite(-5, CONVITE).novaContagem, 1);
  assert.equal(
    registrarVerificacaoAceite(999, CONVITE).novaContagem,
    MAX_VERIFICACOES_ACEITE_CONVITE,
  );
  assert.equal(registrarVerificacaoAceite(Number.NaN, CONVITE).novaContagem, 1);
});

test("estaNaCategoriaEspecialVerificacao: só true a partir do teto da PRÓPRIA família", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(0, CONVITE), false);
  assert.equal(
    estaNaCategoriaEspecialVerificacao(2, CONVITE),
    false,
    "convite: 2 ainda é ativa, teto é 3",
  );
  assert.equal(estaNaCategoriaEspecialVerificacao(3, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(1, AGENDAMENTO), false);
  assert.equal(
    estaNaCategoriaEspecialVerificacao(2, AGENDAMENTO),
    true,
    "agendamento: teto continua 2",
  );
});

test("os rótulos de reagendamento simples (getRotuloReagendarCadencia) continuam status-only, inalterados — fallback de quando a verificação estiver indisponível", () => {
  assert.match(getRotuloReagendarCadencia(CONVITE) ?? "", /\+2 dias/);
  assert.match(getRotuloReagendarCadencia("Não aceitou") ?? "", /\+7 dias/);
});

test("'Conectado' continua sem prazo automático (nunca inventa data para a apresentação)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-08-04"), null);
});

test("reiniciarVerificacaoAceite: sempre volta a 0 (nunca decrementa parcialmente)", () => {
  assert.equal(reiniciarVerificacaoAceite(), 0);
});

test("podeRegistrarVerificacaoAceite: 'Convite enviado' e 'Não aceitou' são elegíveis", () => {
  assert.equal(podeRegistrarVerificacaoAceite(CONVITE), true);
  assert.equal(podeRegistrarVerificacaoAceite("Não aceitou"), true);
});

test("podeRegistrarVerificacaoAceite: status de mensagem (1º/2º MENSAGEM ENVIADA) nunca é elegível — reagendamento simples continua não contando", () => {
  assert.equal(podeRegistrarVerificacaoAceite("1º MENSAGEM ENVIADA"), false);
  assert.equal(podeRegistrarVerificacaoAceite("2º MENSAGEM ENVIADA"), false);
});

test("podeRegistrarVerificacaoAceite: qualquer outro status (Conectado, Em conversa, Não abordado) nunca é elegível", () => {
  assert.equal(podeRegistrarVerificacaoAceite("Conectado"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Em conversa"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Não abordado"), false);
});

// ---------------------------------------------------------------------------
// RÓTULO COM PRAZO — texto único exibido pela UI (Seções 7/8/9 da tarefa de
// 2026-08-11): nunca "+2"/"+7" na última verificação de cada família.
// ---------------------------------------------------------------------------

test("rótulo com prazo (convite): 1ª = +2 dias, 2ª = +7 dias, 3ª = encerramento, nunca +2/+7 na última", () => {
  assert.equal(
    getRotuloVerificacaoAceiteComPrazo(CONVITE, 0),
    "Ainda não aceitou — reagendar +2 dias",
  );
  assert.equal(
    getRotuloVerificacaoAceiteComPrazo(CONVITE, 1),
    "Ainda não aceitou — reagendar +7 dias",
  );
  const ultimo = getRotuloVerificacaoAceiteComPrazo(CONVITE, 2);
  assert.ok(
    !ultimo.includes("+2 dias") && !ultimo.includes("+7 dias"),
    "a última verificação nunca promete um prazo que não existe",
  );
  assert.match(ultimo, /encerra/);
});

test("rótulo com prazo (agendamento): 1ª = +7 dias, 2ª = encerramento — nunca mostra +2 (família nunca teve esse intervalo)", () => {
  assert.equal(
    getRotuloVerificacaoAceiteComPrazo(AGENDAMENTO, 0),
    "Ainda sem confirmação — reagendar +7 dias",
  );
  const ultimo = getRotuloVerificacaoAceiteComPrazo(AGENDAMENTO, 1);
  assert.ok(!ultimo.includes("+7 dias"));
  assert.match(ultimo, /encerra/);
});

test("getRotuloVerificacaoAceite dá um rótulo específico por família, nunca 'Ainda não aceitou' fora do contexto de convite", () => {
  assert.equal(getRotuloVerificacaoAceite(CONVITE), "Ainda não aceitou");
  assert.equal(getRotuloVerificacaoAceite(AGENDAMENTO), "Ainda sem confirmação");
  assert.equal(getRotuloVerificacaoAceite("Apresentação enviada"), "Ainda sem resposta");
  assert.equal(
    getRotuloVerificacaoAceite("Em nutrição"),
    null,
    "'Em nutrição' não é elegível — não tem cadência para verificar",
  );
});

// ---------------------------------------------------------------------------
// PATCH ENVIADO AO BANCO — revalidação determinística da regra.
//
// Antes, o patch era montado dentro da mutation (useAtividadesData) e só dava
// para conferir lendo o código. Estes testes afirmam o efeito da ação sem
// escrever em nenhum contato real: nem no banco de produção, nem em fixture
// nenhuma.
// ---------------------------------------------------------------------------

const AGORA = "2026-08-05T12:00:00.000Z";
const HOJE = "2026-08-05";

test("1ª verificação (convite): grava contagem 1, carimba a data e empurra o follow-up +2 dias", () => {
  const { resultado, patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE);
  assert.equal(resultado.novaContagem, 1);
  assert.equal(patch.verificacoes_convite, 1);
  assert.equal(patch.verificacao_convite_em, AGORA);
  assert.equal(patch.proximo_followup, somarDias(HOJE, 2));
});

test("2ª verificação (convite): grava contagem 2, empurra o follow-up +7 dias — NUNCA +2 de novo", () => {
  const { resultado, patch } = montarPatchVerificacaoAceite(1, CONVITE, AGORA, HOJE);
  assert.equal(resultado.novaContagem, 2);
  assert.equal(resultado.exigeNovaData, true);
  assert.equal(patch.proximo_followup, somarDias(HOJE, 7));
});

test("3ª (última) verificação (convite) NÃO empurra o follow-up", () => {
  // Empurrar aqui manteria o contato pendente para sempre — é justamente o
  // volume de atrasadas que o teto da família veio eliminar.
  const { resultado, patch } = montarPatchVerificacaoAceite(2, CONVITE, AGORA, HOJE);
  assert.equal(resultado.novaContagem, MAX_VERIFICACOES_ACEITE_CONVITE);
  assert.equal(resultado.moverParaCategoriaEspecial, true);
  assert.equal("proximo_followup" in patch, false, "a última verificação não reagenda nada");
});

test("1ª (e última) verificação (agendamento) empurra +7; 2ª não empurra nada", () => {
  const primeira = montarPatchVerificacaoAceite(0, AGENDAMENTO, AGORA, HOJE);
  assert.equal(primeira.patch.proximo_followup, somarDias(HOJE, 7));
  const segunda = montarPatchVerificacaoAceite(1, AGENDAMENTO, AGORA, HOJE);
  assert.equal("proximo_followup" in segunda.patch, false);
  assert.equal(segunda.resultado.moverParaCategoriaEspecial, true);
});

test("já no teto da família: o patch não incrementa além do máximo", () => {
  const { patch } = montarPatchVerificacaoAceite(
    MAX_VERIFICACOES_ACEITE_CONVITE,
    CONVITE,
    AGORA,
    HOJE,
  );
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE_CONVITE);
  assert.equal("proximo_followup" in patch, false);
});

test("dado legado acima do teto volta ao teto da família, nunca cresce", () => {
  const { patch } = montarPatchVerificacaoAceite(7, CONVITE, AGORA, HOJE);
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE_CONVITE);
});

test("o patch NUNCA altera o status do contato", () => {
  // Verificação de aceite responde "ainda não aceitou", não "avançou de etapa".
  // Mexer no status aqui faria a cadência pular etapa sem ninguém pedir.
  for (const contagem of [0, 1, 2, 3]) {
    const { patch } = montarPatchVerificacaoAceite(contagem, CONVITE, AGORA, HOJE);
    assert.equal("status" in patch, false, `contagem ${contagem} não pode mexer no status`);
  }
});

test("o patch só toca as três colunas previstas", () => {
  const { patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE);
  assert.deepEqual(Object.keys(patch).sort(), [
    "proximo_followup",
    "verificacao_convite_em",
    "verificacoes_convite",
  ]);
});

test("hoje tem default (hojeISO()) — determinístico só quando o teste passa o 4º parâmetro", () => {
  const { patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA);
  assert.equal(typeof patch.proximo_followup, "string");
  assert.match(patch.proximo_followup as string, /^\d{4}-\d{2}-\d{2}$/);
});

test("duas chamadas seguidas a partir do MESMO estado produzem o MESMO patch", () => {
  // Idempotência por construção: clique duplo ou retry não pode virar duas
  // verificações. A trava real contra concorrência é o
  // `.eq("verificacoes_convite", contagemAtual)` da mutation; aqui garante-se
  // que o lado puro nunca contribui para um incremento duplo.
  const a = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE).patch;
  const b = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE).patch;
  assert.deepEqual(a, b);
});

test("a sequência completa (convite) termina em 3 e para", () => {
  let contagem = 0;
  const historico: number[] = [];
  for (let i = 0; i < 6; i++) {
    const { resultado } = montarPatchVerificacaoAceite(contagem, CONVITE, AGORA, HOJE);
    contagem = resultado.novaContagem;
    historico.push(contagem);
  }
  assert.deepEqual(historico, [1, 2, 3, 3, 3, 3], "nunca existe uma 4ª verificação");
});

test("a sequência completa (agendamento) termina em 2 e para — inalterada", () => {
  let contagem = 0;
  const historico: number[] = [];
  for (let i = 0; i < 5; i++) {
    const { resultado } = montarPatchVerificacaoAceite(contagem, AGENDAMENTO, AGORA, HOJE);
    contagem = resultado.novaContagem;
    historico.push(contagem);
  }
  assert.deepEqual(historico, [1, 2, 2, 2, 2], "continua sem uma 3ª verificação nesta família");
});

// ---------------------------------------------------------------------------
// GARANTIA ESTÁTICA — nenhum outro caminho incrementa a contagem.
//
// A regra central é "conta SOMENTE quando o usuário confirma explicitamente
// 'Ainda não aceitou'". Nenhum teste de função pura consegue provar isso: o
// risco é outro fluxo (reagendar, editar, importar, mudar status) passar a
// escrever a coluna. Estes testes leem os arquivos e falham quando um
// gravador novo aparece.
// ---------------------------------------------------------------------------

const RAIZ = path.join(process.cwd(), "src");

/** Arquivos .ts/.tsx de src/, exceto testes e o schema gerado. */
function arquivosFonte(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) return arquivosFonte(completo);
    if (!/\.tsx?$/.test(e.name)) return [];
    if (e.name.endsWith(".test.ts") || e.name.endsWith(".test.tsx")) return [];
    if (completo.includes(path.join("integrations", "supabase"))) return [];
    return [completo];
  });
}

test("só três lugares escrevem verificacoes_convite, e todos são deliberados", () => {
  // `.update({...verificacoes_convite...})` — qualquer arquivo fora desta lista
  // é um caminho novo capaz de contar verificação sem o usuário confirmar.
  const gravadores = arquivosFonte(RAIZ).filter((f) => {
    const fonte = fs.readFileSync(f, "utf8");
    return /\.update\(\s*\{[^}]*verificacoes_convite/s.test(fonte);
  });
  const relativos = gravadores.map((f) => path.relative(RAIZ, f).split(path.sep).join("/")).sort();
  assert.deepEqual(
    relativos,
    [
      // "Convite aceito" e "Reativar acompanhamento": os dois ZERAM
      // (reiniciarVerificacaoAceite), nunca incrementam.
      "components/atividades/VerificacoesSemAceiteSection.tsx",
    ],
    "apareceu um gravador novo de verificacoes_convite — conferir se é ação explícita do usuário",
  );
});

test("a única mutation que INCREMENTA usa o montador do domínio", () => {
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  assert.match(hook, /montarPatchVerificacaoAceite\(/);
  // Trava de concorrência: sem o .eq da contagem atual, dois cliques
  // incrementariam duas vezes a partir do mesmo estado.
  assert.match(hook, /\.eq\("verificacoes_convite" as never, contagemAtual\)/);
});

test("o reagendamento simples NUNCA toca a contagem", () => {
  // Reagendar +1/+2 dias é a ação vizinha na mesma linha da tabela; contar
  // verificação nela seria o erro mais fácil de cometer.
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  const inicio = hook.indexOf("const reagendarContatoMut");
  assert.ok(inicio > 0, "não encontrei o bloco do reagendamento simples");
  // Recorta só até o fim DESTA mutation: o que vem depois é o comentário de
  // documentação da mutation de verificação, que naturalmente cita a coluna.
  const candidatos = ["\n  /**", "\n  const "]
    .map((marca) => hook.indexOf(marca, inicio + 1))
    .filter((i) => i > inicio);
  const fim = Math.min(...candidatos);
  assert.ok(Number.isFinite(fim), "não encontrei o fim do bloco do reagendamento simples");
  const bloco = hook.slice(inicio, fim);
  assert.ok(
    !bloco.includes("verificacoes_convite"),
    "o reagendamento simples passou a mexer na contagem de verificações",
  );
});

test("quem está na categoria especial sai da lista normal de atividades", () => {
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  assert.match(
    hook,
    /estaNaCategoriaEspecialVerificacao\(c\.verificacoes_convite \?\? 0, c\.status\)/,
  );
  // E também do Dashboard — senão o card conta quem a lista não mostra.
  const dashboard = fs.readFileSync(path.join(RAIZ, "routes", "index.tsx"), "utf8");
  assert.match(dashboard, /estaNaCategoriaEspecialVerificacao\(/);
});

// ---------------------------------------------------------------------------
// NOME ANTIGO — "3 verificações sem aceite" não pode voltar a aparecer em
// nenhum lugar visível ao usuário (nem em código-fonte do CRM, nem na
// extensão, que espelha esta mesma régua). Continua válido: a régua de
// 2026-08-11 tem 3 CICLOS na família convite, mas a CATEGORIA/rota nunca se
// chamou por número — sempre "Verificações sem aceite".
// ---------------------------------------------------------------------------

test("o nome antigo '3 verificações sem aceite' não aparece em nenhum arquivo-fonte do CRM", () => {
  const ofensores = arquivosFonte(RAIZ).filter((f) =>
    fs.readFileSync(f, "utf8").includes("3 verificações sem aceite"),
  );
  assert.deepEqual(ofensores, [], "nome antigo encontrado — trocar por 'Verificações sem aceite'");
});

test("o nome antigo '3 verificações sem aceite' não aparece na extensão LinkedIn", () => {
  const raizRepo = path.resolve(RAIZ, "..");
  const pastas = ["LinkedIn Profile Extension", "LinkedIn Scr Extension"];
  const ofensores: string[] = [];
  for (const pasta of pastas) {
    const dir = path.join(raizRepo, pasta);
    if (!fs.existsSync(dir)) continue;
    for (const nome of fs.readdirSync(dir)) {
      if (!/\.(js|mjs)$/.test(nome)) continue;
      const completo = path.join(dir, nome);
      if (fs.readFileSync(completo, "utf8").includes("3 verificações sem aceite")) {
        ofensores.push(path.join(pasta, nome));
      }
    }
  }
  assert.deepEqual(
    ofensores,
    [],
    "nome antigo encontrado na extensão — trocar por 'Verificações sem aceite'",
  );
});

// ---------------------------------------------------------------------------
// Testes da regra pura "Verificações sem aceite" — ver
// src/lib/crm/verificacoesAceite.ts. Nenhuma dependência de rede/Supabase.
//
// Régua alterada em 2026-08-04: eram 3 verificações (+2/+2/+2 dias), passaram a
// 2 (+2 e +7). Os testes abaixo foram reescritos para a régua nova; os antigos
// afirmavam "MAX é 3" e "3ª verificação move para a categoria especial".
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
  MAX_VERIFICACOES_ACEITE,
} from "./verificacoesAceite";
import {
  calcularProximoFollowupPorStatus,
  getRotuloReagendarCadencia,
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  somarDias,
} from "./atividades";

test("MAX_VERIFICACOES_ACEITE é 2 (era 3)", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE, 2);
});

test("1ª verificação: 0 -> 1, exige nova data, permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(0);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("2ª verificação: 1 -> 2, NÃO exige nova data, encerra a cadência", () => {
  const r = registrarVerificacaoAceite(1);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("NÃO EXISTE terceira verificação: já em 2, registrar de novo continua 2 e terminal", () => {
  const r = registrarVerificacaoAceite(2);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("nenhuma contagem nunca gera uma 3ª data de verificação", () => {
  // Trava conceitual: exigeNovaData só pode ser true na 1ª verificação.
  for (const atual of [0, 1, 2, 3, 4, 99]) {
    const r = registrarVerificacaoAceite(atual);
    if (r.exigeNovaData) {
      assert.equal(r.novaContagem, 1, `só a 1ª verificação agenda nova data (atual=${atual})`);
    }
    assert.ok(r.novaContagem <= MAX_VERIFICACOES_ACEITE);
  }
});

test("dado legado em 3 (régua antiga) continua terminal, sem escrita no banco", () => {
  // D10: contatos que ficaram em 2 ou 3 pela régua antiga são terminais agora.
  assert.equal(estaNaCategoriaEspecialVerificacao(2), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(3), true);
  assert.equal(registrarVerificacaoAceite(3).novaContagem, MAX_VERIFICACOES_ACEITE);
});

test("nunca lança e nunca devolve valor inválido para entrada corrompida", () => {
  assert.equal(registrarVerificacaoAceite(-5).novaContagem, 1);
  assert.equal(registrarVerificacaoAceite(999).novaContagem, 2);
  assert.equal(registrarVerificacaoAceite(Number.NaN).novaContagem, 1);
});

test("estaNaCategoriaEspecialVerificacao: só true a partir de 2", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(0), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(1), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(2), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(3), true);
});

// ---------------------------------------------------------------------------
// Prazos das duas verificações (2 dias, depois 7)
// ---------------------------------------------------------------------------

test("1ª verificação é 2 dias após o convite", () => {
  assert.equal(DIAS_1A_VERIFICACAO_ACEITE, 2);
  assert.equal(
    calcularProximoFollowupPorStatus("Convite enviado", "2026-08-04"),
    somarDias("2026-08-04", 2),
  );
});

test("2ª verificação é 7 dias após a primeira (era 2)", () => {
  assert.equal(DIAS_2A_VERIFICACAO_ACEITE, 7);
  assert.equal(
    calcularProximoFollowupPorStatus("Não aceitou", "2026-08-06"),
    somarDias("2026-08-06", 7),
  );
});

test("os rótulos de reagendamento acompanham os prazos reais", () => {
  assert.match(getRotuloReagendarCadencia("Convite enviado") ?? "", /\+2 dias/);
  assert.match(getRotuloReagendarCadencia("Não aceitou") ?? "", /\+7 dias/);
});

test("'Conectado' continua sem prazo automático (nunca inventa data para a apresentação)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-08-04"), null);
});

test("reiniciarVerificacaoAceite: sempre volta a 0 (nunca decrementa parcialmente)", () => {
  assert.equal(reiniciarVerificacaoAceite(), 0);
});

test("podeRegistrarVerificacaoAceite: só 'Convite enviado' e 'Não aceitou' são elegíveis", () => {
  assert.equal(podeRegistrarVerificacaoAceite("Convite enviado"), true);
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
// PATCH ENVIADO AO BANCO — revalidação determinística da regra.
//
// Antes, o patch era montado dentro da mutation (useAtividadesData) e só dava
// para conferir lendo o código. Estes testes afirmam o efeito da ação sem
// escrever em nenhum contato real: nem no banco de produção, nem em fixture
// nenhuma. A ação nunca foi exercida de ponta a ponta contra a base — a
// tabela `interacoes` tem 0 linhas ligadas a contato e nenhum contato tem
// `verificacoes_convite >= 2` (volumetria de 2026-08-05).
// ---------------------------------------------------------------------------

const AGORA = "2026-08-05T12:00:00.000Z";

test("1ª verificação: grava contagem 1, carimba a data e empurra o follow-up", () => {
  const { resultado, patch } = montarPatchVerificacaoAceite(0, "2026-08-12", AGORA);
  assert.equal(resultado.novaContagem, 1);
  assert.equal(patch.verificacoes_convite, 1);
  assert.equal(patch.verificacao_convite_em, AGORA);
  assert.equal(patch.proximo_followup, "2026-08-12");
});

test("2ª (última) verificação NÃO empurra o follow-up", () => {
  // Empurrar aqui manteria o contato pendente para sempre — é justamente o
  // volume de atrasadas que a régua de 2 verificações veio eliminar.
  const { resultado, patch } = montarPatchVerificacaoAceite(1, "2026-08-12", AGORA);
  assert.equal(resultado.novaContagem, MAX_VERIFICACOES_ACEITE);
  assert.equal(resultado.moverParaCategoriaEspecial, true);
  assert.equal("proximo_followup" in patch, false, "a última verificação não reagenda nada");
});

test("já no limite: o patch não incrementa além do máximo", () => {
  const { patch } = montarPatchVerificacaoAceite(MAX_VERIFICACOES_ACEITE, "2026-08-12", AGORA);
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE);
  assert.equal("proximo_followup" in patch, false);
});

test("dado legado acima do limite volta ao limite, nunca cresce", () => {
  const { patch } = montarPatchVerificacaoAceite(7, "2026-08-12", AGORA);
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE);
});

test("o patch NUNCA altera o status do contato", () => {
  // Verificação de aceite responde "ainda não aceitou", não "avançou de etapa".
  // Mexer no status aqui faria a cadência pular etapa sem ninguém pedir.
  for (const contagem of [0, 1, 2]) {
    const { patch } = montarPatchVerificacaoAceite(contagem, "2026-08-12", AGORA);
    assert.equal("status" in patch, false, `contagem ${contagem} não pode mexer no status`);
  }
});

test("sem próxima data calculada, o patch não inventa uma", () => {
  // calcularProximoFollowupPorStatus devolve null para status fora da cadência.
  const { patch } = montarPatchVerificacaoAceite(0, null, AGORA);
  assert.equal("proximo_followup" in patch, false);
});

test("o patch só toca as três colunas previstas", () => {
  const { patch } = montarPatchVerificacaoAceite(0, "2026-08-12", AGORA);
  assert.deepEqual(Object.keys(patch).sort(), [
    "proximo_followup",
    "verificacao_convite_em",
    "verificacoes_convite",
  ]);
});

test("a data do follow-up vem de fora — a régua de prazo não é reimplementada aqui", () => {
  // A régua real (+2 / +7 dias) é de atividades.ts e já tem teste próprio
  // acima. Este arquivo nunca deve recalcular prazo por conta própria.
  const proxima = calcularProximoFollowupPorStatus("Convite enviado", "2026-08-05");
  const { patch } = montarPatchVerificacaoAceite(0, proxima, AGORA);
  assert.equal(patch.proximo_followup, somarDias("2026-08-05", DIAS_1A_VERIFICACAO_ACEITE));
});

test("duas chamadas seguidas a partir do MESMO estado produzem o MESMO patch", () => {
  // Idempotência por construção: clique duplo ou retry não pode virar duas
  // verificações. A trava real contra concorrência é o
  // `.eq("verificacoes_convite", contagemAtual)` da mutation; aqui garante-se
  // que o lado puro nunca contribui para um incremento duplo.
  const a = montarPatchVerificacaoAceite(0, "2026-08-12", AGORA).patch;
  const b = montarPatchVerificacaoAceite(0, "2026-08-12", AGORA).patch;
  assert.deepEqual(a, b);
});

test("a sequência completa termina em 2 e para", () => {
  let contagem = 0;
  const historico: number[] = [];
  for (let i = 0; i < 5; i++) {
    const { resultado } = montarPatchVerificacaoAceite(contagem, "2026-08-12", AGORA);
    contagem = resultado.novaContagem;
    historico.push(contagem);
  }
  assert.deepEqual(historico, [1, 2, 2, 2, 2], "nunca existe uma 3ª verificação");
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
  assert.match(hook, /estaNaCategoriaEspecialVerificacao\(c\.verificacoes_convite \?\? 0\)/);
  // E também do Dashboard — senão o card conta quem a lista não mostra.
  const dashboard = fs.readFileSync(path.join(RAIZ, "routes", "index.tsx"), "utf8");
  assert.match(dashboard, /estaNaCategoriaEspecialVerificacao\(/);
});

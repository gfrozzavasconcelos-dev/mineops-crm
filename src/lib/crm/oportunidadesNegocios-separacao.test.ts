// ---------------------------------------------------------------------------
// SEPARAÇÃO entre Contato, Oportunidade e Negócio — invariantes travadas.
//
// São três entidades com vocabulários próprios e propósitos diferentes
// (reestruturação Leads → Oportunidades → Negócios, 2026-08-27):
//
//   Contato      status de PROSPECÇÃO (convite, conexão, mensagem, agendamento…)
//   Oportunidade ETAPA da oportunidade comercial CONCRETA (Agendado → Em
//                proposta → Ganho/Perdido) — nunca prospecção inicial.
//   Negócio      STATUS do CICLO CONTRATUAL de uma venda já fechada (Ativo/
//                Em renovação/Encerrado) — nunca pré-venda/negociação.
//
// Misturar os TRÊS continua sendo o erro mais fácil de cometer, mas a partir
// desta reestruturação a régua de Oportunidade compartilha DE PROPÓSITO as
// mesmas 4 palavras da cauda da régua de Contato (Agendado/Em proposta/Ganho/
// Perdido) — pedido explícito de que a tela "converse" com os status de
// Contato. Isso é uma interseção CONHECIDA e intencional, testada abaixo; o
// que continua proibido é qualquer sincronização automática entre as tabelas
// (ver Seção "nenhuma criação automática") e qualquer palavra em comum entre
// Oportunidade e Negócio (pré-venda vs. pós-venda são conceitos disjuntos).
//
// Este arquivo não reimplementa nenhuma regra: lê as listas oficiais e o código
// real das telas, e falha quando a separação começa a vazar.
//
// Rodar: npx tsx --test src/lib/crm/oportunidadesNegocios-separacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ETAPAS_FUNIL, STATUS_NEGOCIO } from "./constants";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// ---------------------------------------------------------------------------
// Vocabulários separados
// ---------------------------------------------------------------------------

test("etapa de oportunidade e status de negócio são listas DISTINTAS", () => {
  // Oportunidade = oportunidade comercial concreta ainda não fechada; Negócio =
  // ciclo contratual de uma venda já fechada. Se as listas convergissem, as
  // duas telas passariam a ser a mesma coisa com dois nomes.
  assert.notDeepEqual([...ETAPAS_FUNIL], [...STATUS_NEGOCIO]);
});

test("status de CONTATO e etapa de Oportunidade — interseção AMPLIADA de propósito (reestruturação Leads → Oportunidades → Negócios, 2026-08-27)", () => {
  // Continuam sendo LISTAS DIFERENTES (9 status de Contato vs. 4 macroetapas
  // de Oportunidade) — o que mudou é que, a partir desta reestruturação, as 4
  // macroetapas de Oportunidade ("Agendado"/"Em proposta"/"Ganho"/"Perdido")
  // são DELIBERADAMENTE as mesmas 4 palavras da cauda da régua de Contato —
  // pedido explícito da tarefa ("a visualização precisa 'conversar' com os
  // status dos Contatos"). Isso NUNCA funde as entidades: Contato e
  // Oportunidade continuam tabelas/registros distintos, sem sync automático
  // (ver situacaoEmpresa/getProximaAcaoEmpresa em situacao.ts, que recebem
  // oportunidades só por compatibilidade de assinatura, nunca leem etapa).
  // Esta interseção NÃO deve crescer além do array abaixo sem uma decisão
  // igualmente deliberada — mesmo espírito de guarda do teste anterior.
  assert.notDeepEqual([...ETAPAS_FUNIL], [...STATUS_ABORDAGEM_OFICIAIS]);
  const iguais = ETAPAS_FUNIL.filter((e) =>
    (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(e),
  );
  assert.deepEqual(iguais, ["Agendado", "Em proposta", "Ganho", "Perdido"]);
});

test("nenhuma etapa de Oportunidade coincide com status de Negócio (reestruturação de 2026-08-27 zerou a interseção)", () => {
  // Antes desta reestruturação, "Proposta enviada" existia nos dois
  // vocabulários (Negócio ainda era um segundo pipeline de pré-venda).
  // Negócio passou a ser só ciclo CONTRATUAL (Ativo/Em renovação/Encerrado) —
  // nenhuma palavra em comum resta de propósito: se esta lista deixar de
  // estar vazia, os vocabulários de pré-venda e pós-venda voltaram a se
  // misturar.
  const iguais = ETAPAS_FUNIL.filter((e) => (STATUS_NEGOCIO as readonly string[]).includes(e));
  assert.deepEqual(iguais, []);
});

// ---------------------------------------------------------------------------
// Nenhuma criação automática
// ---------------------------------------------------------------------------

test("registrar interação NUNCA cria oportunidade nem negócio", () => {
  // A criação precisa ser explícita e auditável: um evento comercial não pode
  // materializar um registro de pipeline sozinho, ou o funil vira reflexo de
  // clique em vez de decisão comercial.
  for (const arquivo of [
    ["src", "lib", "crm", "registrarInteracao.ts"],
    ["src", "hooks", "useRegistrarInteracao.ts"],
    // RegistrarInteracaoDialog.tsx foi removido em 2026-08-13 (reformulação do
    // raio): o formulário paralelo deixou de existir — o raio agora só navega
    // para o diálogo oficial de /interacoes, coberto pelo teste de rotas abaixo.
    ["src", "components", "comercial", "AcoesRapidasContato.tsx"],
  ]) {
    const fonte = ler(...arquivo);
    assert.ok(
      !/from\(["'](oportunidades|negocios)["']\)/.test(fonte),
      `${arquivo.join("/")} passou a tocar oportunidades/negócios`,
    );
  }
});

test("a extensão nunca cria oportunidade nem negócio", () => {
  const fonte = ler("LinkedIn Profile Extension", "background.js");
  assert.ok(!/\boportunidades\?/.test(fonte), "a extensão passou a escrever em oportunidades");
  assert.ok(!/\bnegocios\?/.test(fonte), "a extensão passou a escrever em negócios");
});

test("oportunidade e negócio só são criados por submit explícito de formulário", () => {
  // O insert precisa continuar atrás de uma mutation disparada por onSubmit —
  // nunca de um efeito, de um watcher ou de uma mudança de status.
  const oportunidades = ler("src", "routes", "oportunidades.tsx");
  // \s* (não só "\.insert" direto): prettier pode quebrar a chamada encadeada
  // em múltiplas linhas — o que importa é ".insert" ser o próximo método na
  // MESMA cadeia, nunca a formatação exata numa única linha (mesmo ajuste
  // feito para "negocios" abaixo).
  assert.match(oportunidades, /from\("oportunidades"\)\s*\.insert/);
  assert.match(oportunidades, /onSubmit=\{\(\) => editing && saveMut\.mutate\(editing\)\}/);
  // Nenhum useEffect dispara a mutation de salvar.
  assert.ok(
    !/useEffect\([^)]*saveMut\.mutate/s.test(oportunidades),
    "salvar oportunidade passou a ser disparado por efeito",
  );

  const negocios = ler("src", "routes", "negocios", "index.tsx");
  // \s* entre ")" e ".insert" (não só "\.insert" direto): prettier pode
  // quebrar a chamada encadeada em múltiplas linhas quando ultrapassa a
  // largura configurada — o que importa é que ".insert" seja o próximo
  // método na MESMA cadeia after ".from(\"negocios\")", nunca a formatação
  // exata numa única linha.
  assert.match(negocios, /from\("negocios"\)\s*\.insert/);
  assert.ok(
    !/useEffect\([^)]*saveMut\.mutate/s.test(negocios),
    "salvar negócio passou a ser disparado por efeito",
  );
});

// ---------------------------------------------------------------------------
// Cada tela mede o que é dela
// ---------------------------------------------------------------------------

test("o card do Dashboard conta SÓ oportunidades, nunca oportunidades + negócios", () => {
  // Achado anterior da auditoria de publicação: o card somava as duas tabelas
  // e a página de destino listava só uma. Desde a agregação server-side
  // (2026-08-26), a contagem roda dentro da RPC dashboard_kpis_agregados —
  // oportunidades_abertas e negocios_ativos são campos SEPARADOS no retorno
  // (nunca somados na SQL), e o card "Oportunidades abertas" no Dashboard lê
  // só agregados?.oportunidades_abertas.
  const indexFonte = ler("src", "routes", "index.tsx");
  assert.match(indexFonte, /agregados\?\.oportunidades_abertas/);
  assert.doesNotMatch(
    indexFonte,
    /oportunidades_abertas\s*\+\s*.*negocios/,
    "oportunidades_abertas nunca pode ser somado a negócios no Dashboard",
  );
  const migracao = ler(
    "supabase",
    "migrations",
    "20260826100000_dashboard_agregacao_server_side.sql",
  );
  assert.match(
    migracao,
    /'oportunidades_abertas',\s*ao\.oportunidades_abertas/,
    "a RPC precisa devolver oportunidades_abertas como campo próprio, nunca somado a negócios",
  );
});

test("Atividades trata oportunidade e negócio como origens distintas", () => {
  // A aba mistura as duas por conveniência operacional, mas cada linha carrega
  // sua origem e o filtro "Tipo" existe justamente para separá-las de novo.
  const hook = ler("src", "hooks", "useAtividadesData.ts");
  assert.match(hook, /origem: "oportunidade"/);
  assert.match(hook, /origem: "negocio"/);
});

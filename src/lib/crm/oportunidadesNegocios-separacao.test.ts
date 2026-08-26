// ---------------------------------------------------------------------------
// SEPARAÇÃO entre Contato, Oportunidade e Negócio — invariantes travadas.
//
// São três entidades com vocabulários próprios e propósitos diferentes:
//
//   Contato      status de ABORDAGEM (prospecção: convite, conexão, mensagem)
//   Oportunidade ETAPA do avanço comercial inicial (apresentação → negociação)
//   Negócio      STATUS de proposta/negociação avançada
//
// Misturá-los é o erro mais fácil de cometer aqui, porque os três têm valores
// com nomes parecidos ("Reunião agendada" existe em contato E em oportunidade,
// "Proposta enviada" existe em oportunidade E em negócio). Cada um significa
// uma coisa no seu contexto: o do contato descreve a prospecção da PESSOA, o da
// oportunidade descreve o avanço do NEGÓCIO com a empresa.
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
  // Oportunidade = avanço comercial inicial; Negócio = proposta/negociação
  // avançada. Se as listas convergissem, as duas telas passariam a ser a
  // mesma coisa com dois nomes.
  assert.notDeepEqual([...ETAPAS_FUNIL], [...STATUS_NEGOCIO]);
});

test("status de CONTATO nunca é usado como etapa de oportunidade", () => {
  // "Reunião agendada" existia nos dois vocabulários até a remoção de status
  // obsoletos (2026-08-07) — deixou de ser status oficial de contato (a
  // reunião em si continua existindo, só que exclusivamente no módulo
  // Oportunidades). O que não pode acontecer é a lista do contato virar a
  // lista da oportunidade.
  assert.notDeepEqual([...ETAPAS_FUNIL], [...STATUS_ABORDAGEM_OFICIAIS]);
  const iguais = ETAPAS_FUNIL.filter((e) =>
    (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(e),
  );
  // A interseção existe, é pequena e é CONHECIDA — se crescer, alguém está
  // fundindo os vocabulários:
  //   "Ganho"/"Perdido" — desfecho (positivo/negativo) existe nos dois planos,
  //               e um não implica o outro: ganhar/perder a oportunidade não
  //               muda o contato automaticamente (sem acoplamento novo, ver
  //               Seção 10 da reestruturação de ponta a ponta, 2026-08-08).
  assert.deepEqual(iguais, ["Ganho", "Perdido"]);
});

test("nenhuma etapa de oportunidade coincide com status de negócio, exceto as conhecidas", () => {
  const iguais = ETAPAS_FUNIL.filter((e) => (STATUS_NEGOCIO as readonly string[]).includes(e));
  assert.deepEqual(iguais, ["Proposta enviada"]);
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
  assert.match(oportunidades, /from\("oportunidades"\)\.insert/);
  assert.match(oportunidades, /onSubmit=\{\(\) => editing && saveMut\.mutate\(editing\)\}/);
  // Nenhum useEffect dispara a mutation de salvar.
  assert.ok(
    !/useEffect\([^)]*saveMut\.mutate/s.test(oportunidades),
    "salvar oportunidade passou a ser disparado por efeito",
  );

  const negocios = ler("src", "routes", "negocios", "index.tsx");
  assert.match(negocios, /from\("negocios"\)\.insert/);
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

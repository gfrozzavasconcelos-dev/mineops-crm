// ---------------------------------------------------------------------------
// "Empresas sem abordagem" e "Empresas sem agendamento" (cards do Dashboard +
// views homônimas da listagem de Empresas) — REESCRITO em 2026-09-16 (decisão
// de produto explícita do usuário, que substitui a versão anterior testada
// aqui, de mais cedo no mesmo dia).
//
// A versão anterior corrigiu o bug real da RPC `dashboard_kpis_agregados`
// (contava só o status ATUAL — "Agendado"/"Em proposta"/"Ganho" não batiam
// `p_status_em_agendamento`, e um contato perdido depois de "Em nutrição"
// deixava de contar) reaproveitando `filtrarContatosQueAlcancaramEtapa`
// ("alcançou esta etapa alguma vez"). ERRADO PARA ESTES DOIS CARDS: o usuário
// definiu explicitamente que "sem abordagem"/"sem agendamento" são condição
// de ESTADO ATUAL — um contato que passou por "Em nutrição"/"Em agendamento"
// e HOJE está em outro status NÃO prova abordagem/agendamento ativo. Misturar
// marco histórico com estado operacional atual era o bug desta reavaliação.
//
// DEPOIS: `isEmpresaSemAbordagemAtual`/`isEmpresaSemAgendamentoAtual`
// (situacao.ts) — comparação de status ATUAL contra um único literal ("Em
// nutrição"/"Em agendamento"), nunca histórico, nunca rank/etapa-alcançada.
// Os cenários de valor estão testados a fundo em situacao.test.ts — este
// arquivo cobre a AMARRAÇÃO: Dashboard e listagem de Empresas chamam essas
// funções, com os mesmos dados, e o número nunca mais vem da RPC nem de
// `filtrarContatosQueAlcancaramEtapa`.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-empresas-sem-abordagem-agendamento.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  isEmpresaSemAbordagemAtual,
  isEmpresaSemAgendamentoAtual,
  resolverIdsEmpresasSemAbordagemAtual,
  resolverIdsEmpresasSemAgendamentoAtual,
} from "./situacao.ts";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// ---------------------------------------------------------------------------
// 1. Cenários da tarefa (contraste com a fórmula antiga da RPC).
// ---------------------------------------------------------------------------

test("sem abordagem — 1 contato em 'Em nutrição' -> fora do card", () => {
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Em nutrição" }]), false);
});

test("sem abordagem — vários contatos, pelo menos 1 em 'Em nutrição' -> fora do card", () => {
  assert.equal(
    isEmpresaSemAbordagemAtual([
      { status: "Não conectado" },
      { status: "Convite enviado" },
      { status: "Em nutrição" },
    ]),
    false,
  );
});

test("sem abordagem — nenhum contato em 'Em nutrição' -> dentro do card", () => {
  assert.equal(
    isEmpresaSemAbordagemAtual([{ status: "Não conectado" }, { status: "Convite enviado" }]),
    true,
  );
});

test("sem abordagem — contato que esteve historicamente em 'Em nutrição' mas não está mais (ex.: avançou para 'Em agendamento', ou foi 'Perdido') segue o STATUS ATUAL — não conta como abordagem", () => {
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Em agendamento" }]), true);
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Perdido" }]), true);
});

test("sem agendamento — 1 contato em 'Em agendamento' -> fora do card", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em agendamento" }]), false);
});

test("sem agendamento — vários contatos, pelo menos 1 em 'Em agendamento' -> fora do card", () => {
  assert.equal(
    isEmpresaSemAgendamentoAtual([
      { status: "Não conectado" },
      { status: "Em proposta" },
      { status: "Em agendamento" },
    ]),
    false,
  );
});

test("sem agendamento — nenhum contato em 'Em agendamento' -> dentro do card", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em nutrição" }]), true);
});

test("sem agendamento — 'Agendado'/'Em proposta'/'Ganho' NUNCA são confundidos com 'Em agendamento' ativo, mesmo vindo depois na cadência oficial", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Agendado" }]), true);
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em proposta" }]), true);
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Ganho" }]), true);
});

test("sem agendamento — passagem histórica por 'Em agendamento' (contato hoje 'Agendado', avançou; ou hoje 'Perdido') NÃO vale como agendamento ativo — status atual decide", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Agendado" }]), true);
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Perdido" }]), true);
});

// ---------------------------------------------------------------------------
// 2. EMPRESA — nunca contada mais de uma vez, empresas não se contaminam.
// ---------------------------------------------------------------------------

test("empresa com vários contatos nunca é contada mais de uma vez (resolver devolve ids únicos)", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-multi": [
      { status: "Não conectado" },
      { status: "Convite enviado" },
      { status: "Conectado" },
    ],
  };
  const ids = resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa);
  assert.deepEqual(ids, ["e-multi"]);
});

test("empresas diferentes não se contaminam entre si", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-abordada": [{ status: "Em nutrição" }],
    "e-nao-abordada": [{ status: "Convite enviado" }],
  };
  const ids = resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa);
  assert.deepEqual(ids, ["e-nao-abordada"]);
});

// ---------------------------------------------------------------------------
// 3. AMARRAÇÃO ESTÁTICA — Dashboard e listagem de Empresas usam as mesmas
//    funções de situacao.ts, nunca a RPC nem filtrarContatosQueAlcancaramEtapa.
// ---------------------------------------------------------------------------

test("routes/index.tsx: os cards 'Empresas sem abordagem'/'Empresas sem agendamento' usam empresasSemAbordagem/empresasSemAgendamento, nunca agregados?.empresas_sem_abordagem/agendamento (RPC)", () => {
  const fonte = ler("src", "routes", "index.tsx");
  for (const [label, campoEsperado] of [
    ["Empresas sem abordagem", "empresasSemAbordagem"],
    ["Empresas sem agendamento", "empresasSemAgendamento"],
  ] as const) {
    const inicio = fonte.indexOf(`label="${label}"`);
    assert.notEqual(inicio, -1, `card "${label}" não encontrado`);
    const fimTag = fonte.indexOf("/>", inicio);
    const bloco = fonte.slice(inicio, fimTag);
    assert.match(bloco, new RegExp(`value=\\{${campoEsperado}\\}`));
    assert.match(bloco, /search=\{\{\s*view:\s*"sem-(abordagem|agendamento)"\s*\}\}/);
    assert.doesNotMatch(
      bloco,
      /agregados\?\.empresas_sem_(abordagem|agendamento)/,
      "voltar a usar o valor da RPC reintroduziria o bug (só status atual literal, sem rank)",
    );
  }
});

test("routes/index.tsx: empresasSemAbordagem/empresasSemAgendamento vêm de resolverIdsEmpresasSemAbordagemAtual/SemAgendamentoAtual (situacao.ts), NUNCA de filtrarContatosQueAlcancaramEtapa (etapa alcançada é a régua errada para estado atual)", () => {
  const fonte = ler("src", "routes", "index.tsx");
  assert.match(
    fonte,
    /const empresasSemAbordagem = useMemo\(\s*\(\)\s*=>\s*resolverIdsEmpresasSemAbordagemAtual\(contatosPorEmpresa\)\.length/,
  );
  assert.match(
    fonte,
    /const empresasSemAgendamento = useMemo\(\s*\(\)\s*=>\s*resolverIdsEmpresasSemAgendamentoAtual\(contatosPorEmpresa\)\.length/,
  );
});

test("routes/empresas/index.tsx: as views 'sem-abordagem'/'sem-agendamento' resolvem os ids via resolverIdsEmpresasSemAbordagemAtual/SemAgendamentoAtual (situacao.ts) — MESMAS funções do Dashboard", () => {
  const fonte = ler("src", "routes", "empresas", "index.tsx");
  assert.match(
    fonte,
    /import\s*\{[^}]*resolverIdsEmpresasSemAbordagemAtual[^}]*resolverIdsEmpresasSemAgendamentoAtual[^}]*\}\s*from\s*"@\/lib\/crm\/situacao"/,
  );
  assert.match(fonte, /view === "sem-abordagem"/);
  assert.match(fonte, /view === "sem-agendamento"/);
  assert.match(fonte, /resolverIdsEmpresasSemAbordagemAtual\(contatosPorEmpresa\)/);
  assert.match(fonte, /resolverIdsEmpresasSemAgendamentoAtual\(contatosPorEmpresa\)/);
});

test("routes/empresas/index.tsx: o filtro server-side das 3 views 'sem-X' usa exatamente os ids resolvidos (q.in('id', idsPorEstadoAtualEmpresa))", () => {
  const fonte = ler("src", "routes", "empresas", "index.tsx");
  const inicioCase = fonte.indexOf('case "sem-abordagem"');
  assert.notEqual(inicioCase, -1, 'case "sem-abordagem" não encontrado no switch(view)');
  const bloco = fonte.slice(inicioCase, inicioCase + 400);
  assert.match(bloco, /q\.in\("id", idsPorEstadoAtualEmpresa as string\[\]\)/);
});

// ---------------------------------------------------------------------------
// 4. PARIDADE contador/drill-down.
// ---------------------------------------------------------------------------

test("paridade: o número do card === o tamanho da lista de ids que a listagem de Empresas mostraria, para a mesma população de contatos", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-nutricao": [{ status: "Em nutrição" }],
    "e-agendamento": [{ status: "Em agendamento" }],
    "e-nao-abordada": [{ status: "Convite enviado" }],
  };
  const idsSemAbordagem = resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa);
  assert.equal(idsSemAbordagem.length, 2);
  assert.deepEqual(new Set(idsSemAbordagem), new Set(["e-agendamento", "e-nao-abordada"]));
  assert.ok(!idsSemAbordagem.includes("e-nutricao"));

  const idsSemAgendamento = resolverIdsEmpresasSemAgendamentoAtual(contatosPorEmpresa);
  assert.equal(idsSemAgendamento.length, 2);
  assert.deepEqual(new Set(idsSemAgendamento), new Set(["e-nutricao", "e-nao-abordada"]));
  assert.ok(!idsSemAgendamento.includes("e-agendamento"));
});

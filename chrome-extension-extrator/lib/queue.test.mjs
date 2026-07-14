import { test } from "node:test";
import assert from "node:assert/strict";
import {
  criarFila,
  proximoPasso,
  registrarResultado,
  registrarErro,
  pausar,
  retomar,
  cancelar,
  pularPalavraChave,
  pularEmpresa,
  repetirPesquisaComErro,
  progressoDaFila,
  deveOferecerRetomada,
  TTL_FILA_MS,
} from "./queue.js";

const AGORA = "2026-07-14T12:00:00.000Z";
function filaBase() {
  return criarFila({
    modo: "lista",
    empresas: [
      { slug: "acme-corp", urlPessoas: "https://www.linkedin.com/company/acme-corp/people/" },
      { slug: "beta-ltda", urlPessoas: "https://www.linkedin.com/company/beta-ltda/people/" },
    ],
    palavrasChave: ["melhoria contínua", "manutenção"],
    agoraISO: AGORA,
  });
}

test("proximoPasso começa na 1ª empresa e 1ª palavra-chave", () => {
  const p = proximoPasso(filaBase());
  assert.equal(p.empresa.slug, "acme-corp");
  assert.equal(p.palavraChave, "melhoria contínua");
});

test("registrarResultado avança para a próxima palavra-chave da MESMA empresa", () => {
  const f1 = registrarResultado(filaBase(), { itensBrutos: [], agoraISO: AGORA });
  const p = proximoPasso(f1);
  assert.equal(p.empresa.slug, "acme-corp");
  assert.equal(p.palavraChave, "manutenção");
});

test("ao esgotar as palavras-chave de 1 empresa, avança para a próxima empresa (Seção 8: ordem estrita)", () => {
  let f = filaBase();
  f = registrarResultado(f, { itensBrutos: [], agoraISO: AGORA }); // acme / melhoria
  f = registrarResultado(f, { itensBrutos: [], agoraISO: AGORA }); // acme / manutenção -> conclui acme
  assert.equal(f.empresas[0].status, "concluida");
  const p = proximoPasso(f);
  assert.equal(p.empresa.slug, "beta-ltda");
  assert.equal(p.palavraChave, "melhoria contínua");
});

test("fila conclui quando a última empresa termina a última palavra-chave", () => {
  let f = filaBase();
  for (let i = 0; i < 4; i++) f = registrarResultado(f, { itensBrutos: [], agoraISO: AGORA });
  assert.equal(f.status, "concluido");
  assert.equal(proximoPasso(f), null);
});

test("registra itens brutos acumulando na fila", () => {
  const item = {
    nome: "Fulano",
    cargo: "Gerente",
    linkedin: "https://www.linkedin.com/in/fulano",
    empresaSlug: "acme-corp",
  };
  const f = registrarResultado(filaBase(), { itensBrutos: [item], agoraISO: AGORA });
  assert.deepEqual(f.resultadosBrutos, [item]);
});

test("aviso de limite gera exatamente a mensagem pedida (Seção 7)", () => {
  const f = registrarResultado(filaBase(), { itensBrutos: [], avisoLimite: true, agoraISO: AGORA });
  assert.equal(
    f.avisos[0].mensagem,
    "A extração atingiu o limite configurado. Os resultados podem estar incompletos.",
  );
});

test("registrarErro não trava a fila — avança para o próximo passo mesmo assim", () => {
  const f = registrarErro(filaBase(), { mensagem: "timeout", agoraISO: AGORA });
  assert.equal(f.erros.length, 1);
  assert.equal(proximoPasso(f).palavraChave, "manutenção");
});

test("pausar/retomar alternam o status corretamente", () => {
  const f1 = pausar(filaBase(), AGORA);
  assert.equal(f1.status, "pausado");
  const f2 = retomar(f1, AGORA);
  assert.equal(f2.status, "executando");
});

test("pausar não tem efeito se a fila não estiver executando", () => {
  const f1 = cancelar(filaBase(), AGORA);
  const f2 = pausar(f1, AGORA);
  assert.equal(f2.status, "cancelado");
});

test("cancelar interrompe a fila — proximoPasso devolve null mesmo com passos restantes", () => {
  const f = cancelar(filaBase(), AGORA);
  assert.equal(proximoPasso(f), null);
});

test("pularPalavraChave avança sem extrair nada e registra aviso", () => {
  const f = pularPalavraChave(filaBase(), AGORA);
  assert.equal(f.resultadosBrutos.length, 0);
  assert.equal(proximoPasso(f).palavraChave, "manutenção");
  assert.ok(f.avisos[0].mensagem.includes("pulada"));
});

test("pularEmpresa avança direto para a próxima empresa, marcando a atual como pulada", () => {
  const f = pularEmpresa(filaBase(), AGORA);
  assert.equal(f.empresas[0].status, "pulada");
  assert.equal(proximoPasso(f).empresa.slug, "beta-ltda");
});

test("repetirPesquisaComErro reexecuta o mesmo passo e perdoa o último erro", () => {
  const comErro = registrarErro(filaBase(), { mensagem: "timeout", agoraISO: AGORA });
  const f = repetirPesquisaComErro(comErro, AGORA);
  assert.equal(f.erros.length, 0);
  assert.equal(f.status, "executando");
});

test("progressoDaFila reflete empresa/palavra-chave atuais e contagens únicas", () => {
  const item1 = {
    nome: "Fulano",
    linkedin: "https://www.linkedin.com/in/fulano",
    empresaSlug: "acme-corp",
  };
  const item2 = {
    nome: "Fulano",
    linkedin: "https://www.linkedin.com/in/fulano",
    empresaSlug: "acme-corp",
  }; // mesma pessoa, 2ª palavra-chave
  let f = registrarResultado(filaBase(), { itensBrutos: [item1], agoraISO: AGORA });
  f = registrarResultado(f, { itensBrutos: [item2], agoraISO: AGORA });
  const p = progressoDaFila(f);
  assert.equal(p.totalEmpresas, 2);
  assert.equal(
    p.unicosNoTotal,
    1,
    "mesma pessoa em 2 palavras-chave conta 1 vez no total bruto por link",
  );
});

test("progressoDaFila nunca lança com estado ausente", () => {
  assert.equal(progressoDaFila(null), null);
});

test("deveOferecerRetomada: true para fila pausada/executando dentro do TTL", () => {
  const salvo = { status: "pausado", atualizadoEm: AGORA };
  const agoraMs = new Date(AGORA).getTime() + 1000;
  assert.equal(deveOferecerRetomada(salvo, agoraMs), true);
});

test("deveOferecerRetomada: false para fila concluída ou cancelada", () => {
  const agoraMs = new Date(AGORA).getTime() + 1000;
  assert.equal(deveOferecerRetomada({ status: "concluido", atualizadoEm: AGORA }, agoraMs), false);
  assert.equal(deveOferecerRetomada({ status: "cancelado", atualizadoEm: AGORA }, agoraMs), false);
});

test("deveOferecerRetomada: false quando passou do TTL", () => {
  const salvo = { status: "pausado", atualizadoEm: AGORA };
  const agoraMs = new Date(AGORA).getTime() + TTL_FILA_MS + 1000;
  assert.equal(deveOferecerRetomada(salvo, agoraMs), false);
});

test("deveOferecerRetomada nunca lança com entrada ausente", () => {
  assert.equal(deveOferecerRetomada(null, Date.now()), false);
});

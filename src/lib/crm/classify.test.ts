import { test } from "node:test";
import assert from "node:assert/strict";
import { classificarAreaContato, classificarAreaContatoDetalhado, classificarContato } from "./classify.ts";

// classificarAreaContato/classificarAreaContatoDetalhado agora delegam 100%
// para inferirAreaPorCargo (areaClassifier.ts) — cargo é a única fonte da
// área (decisão do negócio); areaOriginal/observacoes/mensagemSugerida são
// aceitos no parâmetro só para não quebrar quem já chama com esses campos,
// mas são ignorados.

test("22. classificarAreaContato: área antiga incorreta/areaOriginal é ignorada — só o cargo decide", () => {
  assert.equal(
    classificarAreaContato({ cargo: "Gerente de Proyectos", areaOriginal: "Operações" }),
    "Projetos",
  );
});

test("24. classificarAreaContato é a função usada pela importação (import-contatos.ts/importar.tsx) — cargo-only", () => {
  assert.equal(classificarAreaContato({ cargo: "Project Manager" }), "Projetos");
  assert.equal(classificarAreaContato({ cargo: "Operations Manager" }), "Operações");
});

test("classificarAreaContatoDetalhado: fallback=true exatamente quando o resultado é 'Outro'", () => {
  const semIndicio = classificarAreaContatoDetalhado({ cargo: "Assistente Administrativo Júnior" });
  assert.equal(semIndicio.area, "Outro");
  assert.equal(semIndicio.fallback, true);

  const comIndicio = classificarAreaContatoDetalhado({ cargo: "Gerente de Projetos" });
  assert.equal(comIndicio.area, "Projetos");
  assert.equal(comIndicio.fallback, false);
});

test("classificarContato (Prioridade) continua funcionando após o cargo-only da área — cargo de liderança + área relevante = Alta", () => {
  assert.equal(classificarContato("Gerente de Projetos"), "Alta");
});

test("classificarContato (Prioridade): cargo sem indício de área (agora 'Outro') não quebra a régua de prioridade", () => {
  const resultado = classificarContato("Assistente Administrativo Júnior");
  assert.ok(["Média", "Descartar"].includes(resultado), `esperado Média ou Descartar, veio ${resultado}`);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classificarAreaContato,
  classificarAreaContatoDetalhado,
  classificarContato,
} from "./classify.ts";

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
  assert.ok(
    ["Média", "Descartar"].includes(resultado),
    `esperado Média ou Descartar, veio ${resultado}`,
  );
});

// Achado real (2026-08-22, ao ligar "Cargo incompatível com SIMUL8" no BI):
// "rh" batia como SUBSTRING pura dentro do nome real de empresa "RHI
// Magnesita" — todo cargo operacional com a empresa no texto (comum em
// headline de LinkedIn) virava "Descartar" por engano. Ver
// contemComoPalavraOuPrefixo em classify.ts.
test("classificarContato (Prioridade): 'RHI Magnesita' no cargo NUNCA descarta por 'rh' ser substring de 'RHI' — cargo operacional real", () => {
  const resultado = classificarContato("Coordenador de produção RHI Magnesita");
  assert.notEqual(resultado, "Descartar", "RHI (nome de empresa) não é RH (função de suporte)");
});

test("classificarContato (Prioridade): 'rh' isolado como palavra continua descartando normalmente (fix não perdeu o caso real)", () => {
  assert.equal(classificarContato("Analista de RH"), "Descartar");
  assert.equal(classificarContato("Gerente de RH e Facilities"), "Descartar");
});

test("classificarContato (Prioridade): 'Rhı Magnesita' (ı turco, fora do intervalo latino-1) também não descarta por 'rh' — \\p{L} cobre letras fora de a-zà-öø-ÿ", () => {
  assert.notEqual(classificarContato("Rhı Magnesita Lean Management"), "Descartar");
});

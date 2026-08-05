// ---------------------------------------------------------------------------
// Testes da ORIGEM DO LEAD — ver src/lib/crm/origemLead.ts.
//
// A origem já é estruturada em `contatos.fonte`; nenhuma migration é envolvida.
//
// Rodar: npx tsx --test src/lib/crm/origemLead.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLeadPrmMinitab, isProspeccaoAtiva, classificarOrigem, LABEL_ORIGEM } from "./origemLead";
import { FONTES, FONTE_PRM_MINITAB } from "./constants";

test("'PRM Minitab' é valor oficial de FONTES (sem coluna nova no banco)", () => {
  assert.ok((FONTES as readonly string[]).includes(FONTE_PRM_MINITAB));
});

test("reconhece o PRM em grafias reais de importação e digitação", () => {
  for (const v of [
    "PRM Minitab",
    "prm minitab",
    "Minitab PRM",
    "PRM da Minitab",
    "MINITAB",
    "prm",
  ]) {
    assert.equal(isLeadPrmMinitab(v), true, `"${v}" deveria ser PRM`);
  }
});

test("não confunde prospecção ativa com lead de parceiro", () => {
  for (const v of ["LinkedIn", "Pesquisa manual", "Base interna", "Evento", "Site da empresa"]) {
    assert.equal(isLeadPrmMinitab(v), false, `"${v}" não é PRM`);
    assert.equal(isProspeccaoAtiva(v), true, `"${v}" é prospecção ativa`);
  }
});

test("'Indicação' e 'Outro' não são nem PRM nem prospecção ativa", () => {
  // Somá-los a qualquer um dos dois lados distorceria a conversão por origem.
  for (const v of ["Indicação", "Outro"]) {
    assert.equal(isLeadPrmMinitab(v), false);
    assert.equal(isProspeccaoAtiva(v), false);
    assert.equal(classificarOrigem(v), "outra");
  }
});

test("origem vazia/nula é 'sem_origem', nunca chutada para um lado", () => {
  for (const v of [null, undefined, "", "   "]) {
    assert.equal(classificarOrigem(v), "sem_origem");
    assert.equal(isLeadPrmMinitab(v), false);
    assert.equal(isProspeccaoAtiva(v), false);
  }
});

test("classificarOrigem é exaustiva e mutuamente exclusiva sobre FONTES", () => {
  for (const f of FONTES) {
    const c = classificarOrigem(f);
    assert.ok(LABEL_ORIGEM[c], `"${f}" caiu numa classificação sem rótulo`);
    const votos = [isLeadPrmMinitab(f), isProspeccaoAtiva(f)].filter(Boolean).length;
    assert.ok(votos <= 1, `"${f}" bate em mais de uma classificação`);
  }
});

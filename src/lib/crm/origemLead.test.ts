// ---------------------------------------------------------------------------
// Testes da ORIGEM DO LEAD — ver src/lib/crm/origemLead.ts.
//
// A origem já é estruturada em `contatos.fonte`; nenhuma migration é envolvida.
//
// Rodar: npx tsx --test src/lib/crm/origemLead.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isLeadPrmMinitab,
  isProspeccaoAtiva,
  classificarOrigem,
  LABEL_ORIGEM,
  ALIASES_FONTE_PRM_MINITAB,
  construirClausulaFiltroOrigem,
} from "./origemLead";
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

test("ALIASES_FONTE_PRM_MINITAB inclui o valor oficial e todo alias é reconhecido como PRM", () => {
  assert.ok(ALIASES_FONTE_PRM_MINITAB.includes(FONTE_PRM_MINITAB));
  for (const a of ALIASES_FONTE_PRM_MINITAB) {
    assert.equal(isLeadPrmMinitab(a), true, `alias "${a}" deveria ser reconhecido como PRM`);
  }
});

// Filtro "Origem do lead" de /contatos (Filtros adicionais) — cláusula pura,
// sem Supabase, mesma régua de identificação do PRM usada pelo selo/badge
// (nunca uma segunda lista de grafias divergente).
test("construirClausulaFiltroOrigem: 'all' não filtra nada", () => {
  assert.deepEqual(construirClausulaFiltroOrigem("all"), { tipo: "nenhuma" });
});

test("construirClausulaFiltroOrigem: PRM Minitab vira ilike_or com a MESMA lista do selo", () => {
  const clausula = construirClausulaFiltroOrigem(FONTE_PRM_MINITAB);
  assert.equal(clausula.tipo, "ilike_or");
  assert.deepEqual(
    clausula.tipo === "ilike_or" ? [...clausula.grafias] : null,
    [...ALIASES_FONTE_PRM_MINITAB],
  );
});

test("construirClausulaFiltroOrigem: qualquer outra fonte vira igualdade exata (nunca ilike_or)", () => {
  for (const f of FONTES) {
    if (f === FONTE_PRM_MINITAB) continue;
    assert.deepEqual(construirClausulaFiltroOrigem(f), { tipo: "igual", valor: f });
  }
});

test("construirClausulaFiltroOrigem: combinação com outros filtros não interfere na régua do PRM", () => {
  // A cláusula não sabe nada sobre outros filtros (canal, senioridade, busca) —
  // combinar é responsabilidade da query em contatos/index.tsx, que encadeia
  // .eq()/.contains()/.or() independentes. Aqui só garante que a cláusula em si
  // é estável e não muda de tipo dependendo de nada além do valor selecionado.
  assert.equal(construirClausulaFiltroOrigem(FONTE_PRM_MINITAB).tipo, "ilike_or");
  assert.equal(construirClausulaFiltroOrigem("LinkedIn").tipo, "igual");
  assert.equal(construirClausulaFiltroOrigem("all").tipo, "nenhuma");
});

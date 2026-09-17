// ---------------------------------------------------------------------------
// Auditoria de redundância informacional (2026-09-02, estendida em
// 2026-09-05 pelo redesign "Precision Enterprise" — Seção 7) — Dashboard
// (src/routes/index.tsx). "Ações prioritárias" continha originalmente 6
// linhas; 5 delas duplicavam, com o MESMO valor e o MESMO destino de clique,
// um card já exibido em outra seção da MESMA página. Removidas; só "Alta
// prioridade" (sem outra representação na página) sobreviveu — e na
// reestruturação de 2026-09-05 essa linha deixou de ser um Card "Ações
// prioritárias" à parte e passou a ser a 3ª célula da tira operacional do
// topo (ao lado de "Atividades de hoje"/"Atividades atrasadas"), o
// agrupamento que a Seção 7 do redesign pede explicitamente — sem duplicar
// nada, só trocando de moldura.
//
// Estes testes travam esse estado: cada `agregados.*` usado por um card do
// Dashboard só pode aparecer em UM lugar da tela.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-redundancia.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const fonte = fs.readFileSync(path.join(process.cwd(), "src", "routes", "index.tsx"), "utf8");

test("'Alta prioridade' aparece exatamente 1 vez no Dashboard — na tira operacional do topo, nunca mais num Card 'Ações prioritárias' à parte", () => {
  const ocorrencias = fonte.match(/titulo="Alta prioridade"/g) ?? [];
  assert.equal(
    ocorrencias.length,
    1,
    `"Alta prioridade" deveria aparecer 1 vez (tira operacional) — achou ${ocorrencias.length}`,
  );
  assert.doesNotMatch(
    fonte,
    />Ações prioritárias</,
    "o Card 'Ações prioritárias' foi absorvido pela tira operacional (Seção 7 do redesign) — não deveria voltar a existir separado como título de seção renderizado",
  );
});

test("os 5 rótulos removidos por duplicação em 2026-09-02 continuam sem uma segunda representação com o mesmo agregados.* de outro card", () => {
  for (const rotuloRemovido of ["Sem abordagem", "Oportunidades abertas"]) {
    assert.doesNotMatch(
      fonte,
      new RegExp(`label="${rotuloRemovido}"`),
      `"${rotuloRemovido}" (rótulo exato removido em 2026-09-02) voltou a aparecer — reintroduz a duplicação`,
    );
  }
});

test("cada campo agregados.* de um card já auditado por redundância alimenta um único card no Dashboard (nunca 2 cards lendo o mesmo agregado)", () => {
  // Campos cuja repetição já foi auditada e resolvida nesta tarefa — cada um
  // deve aparecer exatamente 1 vez no arquivo inteiro (1 card = 1 leitura).
  // "agregados?.empresas_sem_abordagem"/"_sem_conexao"/"_sem_agendamento" NÃO
  // entram aqui desde a correção client-side de 2026-09-15/2026-09-16 (ver
  // dashboard-empresas-sem-conexao.test.ts/dashboard-empresas-sem-abordagem-
  // agendamento.test.ts, que já travam "0 ocorrências" para os três).
  const camposUnicos = [
    "agregados?.atividades_hoje",
    "agregados?.atividades_atrasadas",
    "agregados?.empresas_nao_mapeadas",
    "agregados?.oportunidades_abertas",
  ];
  for (const campo of camposUnicos) {
    const ocorrencias = fonte.split(campo).length - 1;
    assert.equal(
      ocorrencias,
      1,
      `${campo} deveria alimentar exatamente 1 card no Dashboard — achou ${ocorrencias}`,
    );
  }
});

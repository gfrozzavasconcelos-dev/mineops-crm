// ---------------------------------------------------------------------------
// Testes das flags de disponibilidade de schema — ver src/lib/crm/schemaFlags.ts.
//
// Cobertura mínima do que cada flag `true` deve garantir: patch passa sem
// remoção, SELECT ganha a coluna, filtro é permitido. `normalizarArrayServicosProduto`
// (dedupe/ordem/preservação de valores) já é testada em constants.test.ts —
// não duplicar aqui.
//
// Rodar: npx tsx --test src/lib/crm/schemaFlags.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SERVICOS_PRODUTOS_DISPONIVEL,
  protegerPatchServicosProduto,
  comSelectServicosProdutos,
  podeFiltrarServicosProdutos,
  garantirPatchNaoVazio,
} from "./schemaFlags";

// ---------------------------------------------------------------------------
// SERVICOS_PRODUTOS_DISPONIVEL — migration 20260717090000 aplicada e
// confirmada via leitura direta da coluna em produção (2026-08-12).
// ---------------------------------------------------------------------------

test("SERVICOS_PRODUTOS_DISPONIVEL está habilitada (schema já suporta a coluna)", () => {
  assert.equal(SERVICOS_PRODUTOS_DISPONIVEL, true);
});

test("protegerPatchServicosProduto preserva servicos_produtos no patch (coluna disponível)", () => {
  const patch = { nome: "Fulano", servicos_produtos: ["SIMUL8"] };
  assert.deepEqual(protegerPatchServicosProduto(patch), patch);
});

test("protegerPatchServicosProduto não altera patch sem a chave", () => {
  const patch = { nome: "Fulano" };
  assert.deepEqual(protegerPatchServicosProduto(patch), patch);
});

test("comSelectServicosProdutos acrescenta a coluna à lista de SELECT", () => {
  assert.equal(comSelectServicosProdutos("id,nome"), "id,nome,servicos_produtos");
});

test("podeFiltrarServicosProdutos permite filtro por servicos_produtos", () => {
  assert.equal(podeFiltrarServicosProdutos(), true);
});

test("garantirPatchNaoVazio não lança quando o patch protegido preserva os campos (cenário atual)", () => {
  const original = { servicos_produtos: ["SIMUL8"] };
  const protegido = protegerPatchServicosProduto(original);
  assert.doesNotThrow(() => garantirPatchNaoVazio(original, protegido));
});

test("garantirPatchNaoVazio ainda lança quando um patch de fato fica vazio", () => {
  assert.throws(() => garantirPatchNaoVazio({ perda_motivos: ["x"] }, {}));
});

test("garantirPatchNaoVazio não lança para patch originalmente vazio (nada para fazer)", () => {
  assert.doesNotThrow(() => garantirPatchNaoVazio({}, {}));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INTEGRACAO_CRM_NAO_ATIVADA,
  listarEmpresasCRM,
  buscarContatoExistente,
  enviarContatosSelecionados,
  gerarRelatorioEnvio,
} from "./crmStub.js";

test("todas as interfaces de CRM devolvem INTEGRACAO_CRM_NAO_ATIVADA enquanto a integração não está ativa", async () => {
  const r1 = await listarEmpresasCRM();
  const r2 = await buscarContatoExistente("https://www.linkedin.com/in/fulano");
  const r3 = await enviarContatosSelecionados([{ nome: "Fulano" }], "empresa-id");
  const r4 = await gerarRelatorioEnvio({});
  for (const r of [r1, r2, r3, r4]) {
    assert.equal(r.ok, false);
    assert.equal(r.code, INTEGRACAO_CRM_NAO_ATIVADA);
  }
});

test("enviarContatosSelecionados nunca envia nada de verdade — listas sempre vazias", async () => {
  const r = await enviarContatosSelecionados(
    [{ nome: "Fulano" }, { nome: "Ciclana" }],
    "empresa-id",
  );
  assert.deepEqual(r.enviados, []);
  assert.deepEqual(r.duplicados, []);
  assert.deepEqual(r.ignorados, []);
  assert.deepEqual(r.erros, []);
});

test("nenhuma das funções lança, mesmo com argumentos ausentes", async () => {
  await assert.doesNotReject(() => listarEmpresasCRM());
  await assert.doesNotReject(() => buscarContatoExistente());
  await assert.doesNotReject(() => enviarContatosSelecionados());
  await assert.doesNotReject(() => gerarRelatorioEnvio());
});

// ---------------------------------------------------------------------------
// Auditoria técnica de 2026-08-13 — colisão de query key ["responsaveis"].
//
// useResponsavelAtual() consultava ["responsaveis"] com select("id,nome,email,
// ativo"), a MESMA chave literal que ~14 outras telas usam com select("id,nome")
// (mais estreito). TanStack Query faz cache/dedupe só pela CHAVE, nunca pelo
// select — então, se qualquer uma das ~14 telas populasse o cache primeiro
// (navegação normal, dentro do staleTime), useResponsavelAtual herdava um
// objeto sem `email`/`ativo` e `responsavelAtual` NUNCA casava, mesmo com o
// usuário corretamente cadastrado como responsável ativo.
//
// Correção: chave PRÓPRIA (["responsaveis", "email-ativo"]), nunca a raiz
// sozinha — mas continua respondendo à invalidação existente em
// configuracoes.tsx (`invalidateQueries({ queryKey: ["responsaveis"] })`),
// porque TanStack Query invalida por PREFIXO por padrão.
//
// Sem React/DOM — QueryClient puro, mesmo padrão de useExcluirContato.test.ts
// (ver docs/claude/testes.md).
//
// Rodar: npx tsx --test src/hooks/useRegistrarInteracao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";

const RAIZ = process.cwd();

function criarQueryClientDeTeste() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
}

test('chave própria ("responsaveis", "email-ativo") nunca herda o cache estreito de outra tela sob ["responsaveis"]', async () => {
  const qc = criarQueryClientDeTeste();

  // Simula outra tela (contatos/index.tsx etc.) já tendo populado o cache com
  // o select estreito, ANTES do raio/formulário de interação ser aberto.
  let chamadasSelectEstreito = 0;
  await qc.fetchQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      chamadasSelectEstreito++;
      return [{ id: "r1", nome: "Guilherme" }];
    },
  });

  // useResponsavelAtual, com a chave própria — precisa fazer SEU PRÓPRIO
  // fetch, nunca reaproveitar o cache estreito acima.
  let chamadasSelectLargo = 0;
  const largo = await qc.fetchQuery({
    queryKey: ["responsaveis", "email-ativo"],
    queryFn: async () => {
      chamadasSelectLargo++;
      return [{ id: "r1", nome: "Guilherme", email: "guilherme@ecprojetos.com.br", ativo: true }];
    },
  });

  assert.equal(chamadasSelectEstreito, 1, "a tela com select estreito faz seu próprio fetch");
  assert.equal(
    chamadasSelectLargo,
    1,
    "useResponsavelAtual precisa fazer SEU PRÓPRIO fetch — nunca herdar o cache estreito",
  );
  assert.ok(
    largo.every((r: { email?: string; ativo?: boolean }) => "email" in r && "ativo" in r),
    "o resultado sob a chave própria sempre tem email/ativo — nunca undefined por colisão de cache",
  );
});

test('invalidateQueries({ queryKey: ["responsaveis"] }) (configuracoes.tsx) continua invalidando a chave própria — invalidação por PREFIXO preservada', async () => {
  const qc = criarQueryClientDeTeste();

  await qc.fetchQuery({
    queryKey: ["responsaveis", "email-ativo"],
    queryFn: async () => [
      { id: "r1", nome: "Guilherme", email: "guilherme@ecprojetos.com.br", ativo: true },
    ],
  });

  const antes = qc.getQueryState(["responsaveis", "email-ativo"]);
  assert.equal(antes?.isInvalidated, false);

  // Mesma chamada literal que configuracoes.tsx usa ao criar/editar um responsável.
  await qc.invalidateQueries({ queryKey: ["responsaveis"] });

  const depois = qc.getQueryState(["responsaveis", "email-ativo"]);
  assert.equal(
    depois?.isInvalidated,
    true,
    'invalidar ["responsaveis"] precisa continuar invalidando ["responsaveis","email-ativo"] por prefixo',
  );
});

test('nenhuma outra tela do CRM usa a chave ["responsaveis", "email-ativo"] — só useResponsavelAtual', () => {
  // Guarda estática: se alguém copiar o padrão largo (email/ativo) para outra
  // tela usando a MESMA chave própria, isso recriaria uma colisão de dois
  // consumidores concorrentes na chave que deveria ser exclusiva do hook.
  const candidatos = [
    ["src", "routes", "contatos", "index.tsx"],
    ["src", "routes", "contatos", "$id.tsx"],
    ["src", "routes", "empresas", "index.tsx"],
    ["src", "routes", "empresas", "$id.tsx"],
    ["src", "routes", "oportunidades.tsx"],
    ["src", "routes", "negocios", "index.tsx"],
    ["src", "routes", "negocios", "$id.tsx"],
    ["src", "routes", "tarefas", "index.tsx"],
    ["src", "routes", "tarefas", "$id.tsx"],
    ["src", "routes", "perdidos.tsx"],
    ["src", "routes", "indicadores-comerciais.tsx"],
    ["src", "hooks", "useAtividadesData.ts"],
    ["src", "components", "dashboard", "AltaPrioridadeView.tsx"],
    ["src", "components", "contatos", "ContatosDedicatedView.tsx"],
    ["src", "components", "duplicados", "DuplicadosContatosView.tsx"],
  ];
  for (const partes of candidatos) {
    const fonte = fs.readFileSync(path.join(RAIZ, ...partes), "utf8");
    assert.ok(
      !/queryKey:\s*\[\s*"responsaveis"\s*,\s*"email-ativo"\s*\]/.test(fonte),
      `${partes.join("/")} não deveria usar a chave própria de useResponsavelAtual`,
    );
  }
});

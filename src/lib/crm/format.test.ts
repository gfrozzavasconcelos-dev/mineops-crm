// ---------------------------------------------------------------------------
// Testes das funções de sanitização de busca usadas pelo ContatoCombobox
// (Rodada 4) e pela listagem de Contatos (Rodada 3) — evitam que texto livre
// digitado pelo usuário quebre o filtro .or()/.ilike() do PostgREST.
//
// Rodar: npx tsx --test src/lib/crm/format.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeSearchText,
  escapeIlike,
  getLinkedinHref,
  sanitizeRedirectPath,
  formatarContatosResumo,
  mensagemErroAmigavel,
  isValidEmail,
} from "./format";

test("sanitizeSearchText remove vírgulas e parênteses (delimitadores do .or())", () => {
  assert.equal(sanitizeSearchText("Silva, (Vale)"), "Silva   Vale");
});

test("sanitizeSearchText não afeta texto sem caracteres especiais", () => {
  assert.equal(sanitizeSearchText("Maria Souza"), "Maria Souza");
});

test("sanitizeSearchText remove espaços nas pontas", () => {
  assert.equal(sanitizeSearchText("  João  "), "João");
});

test("escapeIlike escapa % e _ como literais", () => {
  assert.equal(escapeIlike("100%_ok"), "100\\%\\_ok");
});

test("escapeIlike não afeta texto sem curingas", () => {
  assert.equal(escapeIlike("Aaron Draper"), "Aaron Draper");
});

// ---------------------------------------------------------------------------
// getLinkedinHref — usada pelo componente ContatoNomeLinkedin em toda tabela do
// CRM que exibe nome de contato. Nunca deve gerar um href para protocolo
// inseguro ou host fora de linkedin.com, mesmo com dado salvo malformado.
// ---------------------------------------------------------------------------

test("getLinkedinHref aceita URL completa com https://www.linkedin.com", () => {
  assert.equal(
    getLinkedinHref("https://www.linkedin.com/in/aaron-draper"),
    "https://www.linkedin.com/in/aaron-draper",
  );
});

test("getLinkedinHref aceita linkedin.com sem www", () => {
  assert.equal(
    getLinkedinHref("https://linkedin.com/in/aaron-draper"),
    "https://linkedin.com/in/aaron-draper",
  );
});

test("getLinkedinHref completa https:// quando o valor está sem protocolo", () => {
  assert.equal(
    getLinkedinHref("www.linkedin.com/in/aaron-draper"),
    "https://www.linkedin.com/in/aaron-draper",
  );
});

test("getLinkedinHref retorna null para null/undefined/vazio", () => {
  assert.equal(getLinkedinHref(null), null);
  assert.equal(getLinkedinHref(undefined), null);
  assert.equal(getLinkedinHref(""), null);
  assert.equal(getLinkedinHref("   "), null);
});

test("getLinkedinHref rejeita protocolo javascript: (não abre, mesmo com dado salvo malicioso)", () => {
  assert.equal(getLinkedinHref("javascript:alert(1)"), null);
});

test("getLinkedinHref rejeita protocolo data:", () => {
  assert.equal(getLinkedinHref("data:text/html,<script>alert(1)</script>"), null);
});

test("getLinkedinHref rejeita host fora de linkedin.com (ex.: phishing/typosquatting)", () => {
  assert.equal(getLinkedinHref("https://linkedin.com.evil.com/in/x"), null);
  assert.equal(getLinkedinHref("https://not-linkedin.com/in/x"), null);
});

test("getLinkedinHref aceita subdomínio regional (ex.: br.linkedin.com) — mesma regra de host da identidade canônica (linkedinIdentity.ts), a extensão já reconhece essa variação", () => {
  assert.equal(
    getLinkedinHref("https://br.linkedin.com/in/aaron-draper"),
    "https://br.linkedin.com/in/aaron-draper",
  );
});

test("getLinkedinHref não modifica o texto do caminho — só garante protocolo/host seguros", () => {
  const href = getLinkedinHref("https://www.linkedin.com/in/gerson-salas-m%C3%A1rquez-a602a022");
  assert.equal(href, "https://www.linkedin.com/in/gerson-salas-m%C3%A1rquez-a602a022");
});

// ---------------------------------------------------------------------------
// sanitizeRedirectPath — usada pela tela de login (?redirect=) para voltar à
// rota original após autenticar, sem permitir open redirect.
// ---------------------------------------------------------------------------

test("sanitizeRedirectPath aceita caminho relativo simples", () => {
  assert.equal(sanitizeRedirectPath("/contatos"), "/contatos");
  assert.equal(sanitizeRedirectPath("/empresas/123?view=geral"), "/empresas/123?view=geral");
});

test("sanitizeRedirectPath rejeita null/undefined/vazio (usa fallback do chamador)", () => {
  assert.equal(sanitizeRedirectPath(null), null);
  assert.equal(sanitizeRedirectPath(undefined), null);
  assert.equal(sanitizeRedirectPath(""), null);
});

test("sanitizeRedirectPath rejeita caminho absoluto para outro host (open redirect)", () => {
  assert.equal(sanitizeRedirectPath("https://evil.com/phish"), null);
  assert.equal(sanitizeRedirectPath("//evil.com/phish"), null);
  assert.equal(sanitizeRedirectPath("/\\evil.com/phish"), null);
});

test("sanitizeRedirectPath rejeita caminho que não começa com barra", () => {
  assert.equal(sanitizeRedirectPath("contatos"), null);
});

test("sanitizeRedirectPath rejeita /login (evita loop de redirecionamento)", () => {
  assert.equal(sanitizeRedirectPath("/login"), null);
  assert.equal(sanitizeRedirectPath("/login?redirect=/contatos"), null);
  assert.equal(sanitizeRedirectPath("/login#secao"), null);
});

// RouteGuard usa location.href (pathname + search + hash) desde a correção
// desta auditoria — antes usava só pathname e perdia querystrings como
// "?view=..." ao redirecionar para /login. Cobre exatamente a combinação que
// RouteGuard agora passa para esta função.
test("sanitizeRedirectPath aceita pathname + search + hash juntos (RouteGuard usa location.href)", () => {
  assert.equal(
    sanitizeRedirectPath("/contatos?view=alta-prioridade-sem-abordagem#topo"),
    "/contatos?view=alta-prioridade-sem-abordagem#topo",
  );
  assert.equal(sanitizeRedirectPath("/empresas/123#observacoes"), "/empresas/123#observacoes");
});

// ---------------------------------------------------------------------------
// formatarContatosResumo — resumo de contatos vinculados a uma tarefa (Rodada 8,
// Parte 3: uma tarefa pode ter 0, 1 ou vários contatos via tarefa_contatos).
// ---------------------------------------------------------------------------

test("formatarContatosResumo retorna '—' para lista vazia", () => {
  assert.equal(formatarContatosResumo([]), "—");
});

test("formatarContatosResumo retorna só o nome quando há 1 contato", () => {
  assert.equal(formatarContatosResumo([{ nome: "Camilo Cavalcanti" }]), "Camilo Cavalcanti");
});

test("formatarContatosResumo mostra 'Nome +N' quando há vários contatos", () => {
  assert.equal(
    formatarContatosResumo([
      { nome: "Camilo Cavalcanti" },
      { nome: "Maria Souza" },
      { nome: "João Silva" },
    ]),
    "Camilo Cavalcanti +2",
  );
});

// ---------------------------------------------------------------------------
// isValidEmail — usada na validação de "Novo contato" (contatos/index.tsx) e
// "Novo responsável" (configuracoes.tsx), sempre sobre o valor já trimado
// pelo chamador (ver comentário nos dois pontos de uso) — aqui testamos só a
// função em si, formato puro, sem trim (responsabilidade do chamador).
// ---------------------------------------------------------------------------

test("isValidEmail aceita e-mail em formato válido", () => {
  assert.equal(isValidEmail("nome@ecprojetos.com.br"), true);
  assert.equal(isValidEmail("a@b.co"), true);
});

test("isValidEmail rejeita string sem @", () => {
  assert.equal(isValidEmail("nomeecprojetos.com.br"), false);
});

test("isValidEmail rejeita string sem domínio após @", () => {
  assert.equal(isValidEmail("nome@"), false);
});

test("isValidEmail rejeita string sem ponto no domínio", () => {
  assert.equal(isValidEmail("nome@ecprojetos"), false);
});

test("isValidEmail rejeita string vazia", () => {
  assert.equal(isValidEmail(""), false);
});

test("isValidEmail rejeita e-mail com espaço no meio", () => {
  assert.equal(isValidEmail("nome @ecprojetos.com.br"), false);
});

// ---------------------------------------------------------------------------
// mensagemErroAmigavel — usada no onError de mutations (useExcluirContato,
// configuracoes.tsx) para nunca repassar ao usuário o texto cru de um erro do
// Postgres/PostgREST (que pode citar tabela/coluna/constraint interna). Só os
// dois códigos de erro do Postgres mais comuns em mutation de CRUD (23505
// unicidade, 23503 chave estrangeira) recebem mensagem específica; qualquer
// outro código cai na mensagem genérica — mesmo que a mensagem original também
// venha preenchida, ela nunca deve vazar quando há um `code` de banco presente
// e não reconhecido.
// ---------------------------------------------------------------------------

test("mensagemErroAmigavel: código 23505 (unicidade) retorna mensagem específica, nunca a mensagem crua", () => {
  const erroSupabase = {
    code: "23505",
    message: 'duplicate key value violates unique constraint "empresas_nome_normalizado_uniq"',
    details: "Key (nome_normalizado)=(vale) already exists.",
    hint: null,
  };
  assert.equal(mensagemErroAmigavel(erroSupabase), "Já existe um registro com esse mesmo valor.");
});

test("mensagemErroAmigavel: código 23503 (chave estrangeira) retorna mensagem específica, nunca a mensagem crua", () => {
  const erroSupabase = {
    code: "23503",
    message:
      'update or delete on table "empresas" violates foreign key constraint "contatos_empresa_id_fkey" on table "contatos"',
    details: 'Key (id)=(3f2c...) is still referenced from table "contatos".',
    hint: null,
  };
  const resultado = mensagemErroAmigavel(erroSupabase);
  assert.equal(
    resultado,
    "Não é possível concluir: este registro está vinculado a outro dado do sistema.",
  );
  // Garantia explícita: nenhum fragmento do erro bruto (nome de tabela/constraint/coluna) sobrevive.
  assert.equal(/constraint|empresas_nome|contatos_empresa_id_fkey|table "/.test(resultado), false);
});

test("mensagemErroAmigavel: code presente mas desconhecido cai na mensagem genérica, mesmo com message preenchida", () => {
  const erroSupabase = { code: "42501", message: "permission denied for table empresas" };
  assert.equal(mensagemErroAmigavel(erroSupabase), "Não foi possível completar a ação.");
});

test("mensagemErroAmigavel: Error genérico lançado pelo próprio app (sem code) é exibido como está", () => {
  assert.equal(mensagemErroAmigavel(new Error("Nome é obrigatório")), "Nome é obrigatório");
  assert.equal(
    mensagemErroAmigavel(new Error("E-mail em formato inválido")),
    "E-mail em formato inválido",
  );
});

test("mensagemErroAmigavel: objeto sem code nem message cai na mensagem genérica", () => {
  assert.equal(mensagemErroAmigavel({}), "Não foi possível completar a ação.");
});

test("mensagemErroAmigavel: objeto sem code mas com message exibe a message (mesma regra do Error genérico)", () => {
  assert.equal(mensagemErroAmigavel({ message: "Vazio" }), "Vazio");
});

test("mensagemErroAmigavel: string bruta não é ecoada — sem forma seria de distinguir um app-error de um SQL cru, usa a mensagem genérica", () => {
  assert.equal(mensagemErroAmigavel("qualquer texto solto"), "Não foi possível completar a ação.");
});

test("mensagemErroAmigavel: null e undefined nunca lançam, sempre caem na mensagem genérica", () => {
  assert.equal(mensagemErroAmigavel(null), "Não foi possível completar a ação.");
  assert.equal(mensagemErroAmigavel(undefined), "Não foi possível completar a ação.");
});

test("mensagemErroAmigavel: aceita mensagem genérica customizada via 2º parâmetro (contrato público)", () => {
  assert.equal(
    mensagemErroAmigavel({ code: "40001" }, "Tente novamente em instantes."),
    "Tente novamente em instantes.",
  );
  assert.equal(mensagemErroAmigavel(null, "Falha ao salvar."), "Falha ao salvar.");
});

test("mensagemErroAmigavel: fallback é sempre a mesma string determinística quando o parâmetro não é informado", () => {
  const a = mensagemErroAmigavel({ code: "99999" });
  const b = mensagemErroAmigavel({});
  const c = mensagemErroAmigavel(undefined);
  assert.equal(a, b);
  assert.equal(b, c);
  assert.equal(a, "Não foi possível completar a ação.");
});

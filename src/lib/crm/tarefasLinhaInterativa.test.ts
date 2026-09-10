// ---------------------------------------------------------------------------
// Tarefas mais dinâmicas (2026-09-10): título da tarefa clicável (via
// `TaskLink`, componente já existente) + ícone de olho ao lado do título
// quando há observação real. Estes testes travam, por inspeção de
// código-fonte (mesma técnica de `taxonomiaCanonica.test.ts`), que:
//   - a listagem nunca ganhou uma coluna nova só para o olho;
//   - o olho reaproveita `observacoes`, já selecionado na query da listagem
//     (nenhum fetch por linha / N+1);
//   - a regra de "observação vazia não mostra olho" está implementada;
//   - a linha da tabela em si nunca virou um link (só título e olho).
//
// Homologação desta mesma tarefa encontrou uma regressão real e PRÉ-EXISTENTE
// (não introduzida agora, mas diretamente relacionada: título e olho levam
// ambos a `/tarefas/$id`): `src/routes/tarefas.tsx` definia `/tarefas` como
// rota de LAYOUT (arquivo direto, não `index.tsx`), então `tarefas/$id.tsx`
// nested como filha dela — mas o layout nunca renderizava `<Outlet />`, então
// `/tarefas/$id` nunca aparecia (nem por clique nem por URL direta). Corrigido
// movendo o arquivo para `src/routes/tarefas/index.tsx`, o mesmo padrão já
// usado por Contatos/Empresas/Negócios (`<entidade>/index.tsx` +
// `<entidade>/$id.tsx` como rotas IRMÃS, ambas sob a raiz, sem layout
// intermediário) — nenhuma rota nova, nenhuma infraestrutura nova, só a
// mesma convenção que o resto do CRM já usa.
//
// Rodar: npx tsx --test src/lib/crm/tarefasLinhaInterativa.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const raiz = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(raiz, ...p), "utf8");
function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const tarefas = semComentarios(ler("src", "routes", "tarefas", "index.tsx"));
const iconeObservacao = semComentarios(
  ler("src", "components", "tarefas", "IconeObservacaoTarefa.tsx"),
);

test("tarefas/index.tsx e tarefas/$id.tsx são rotas irmãs (mesmo padrão de Contatos/Empresas), nunca um layout sem Outlet", () => {
  assert.ok(
    fs.existsSync(path.join(raiz, "src", "routes", "tarefas", "index.tsx")),
    "a listagem precisa estar em tarefas/index.tsx, não em tarefas.tsx (senão /tarefas/$id nested sem Outlet e nunca renderiza)",
  );
  assert.ok(
    !fs.existsSync(path.join(raiz, "src", "routes", "tarefas.tsx")),
    "tarefas.tsx não pode voltar a existir — reintroduziria a rota de layout que quebrava /tarefas/$id",
  );
  assert.match(tarefas, /createFileRoute\("\/tarefas\/"\)/);
});

test("IconeObservacaoTarefa só existe quando há observação real (nunca null/vazia/só espaços)", () => {
  assert.match(
    iconeObservacao,
    /if\s*\(!observacoes\s*\|\|\s*!observacoes\.trim\(\)\)\s*return null;/,
  );
});

test("IconeObservacaoTarefa usa o ícone real do design system (lucide-react Eye), nunca emoji", () => {
  assert.match(iconeObservacao, /import\s*\{\s*Eye\s*\}\s*from\s*"lucide-react"/);
  assert.doesNotMatch(iconeObservacao, /👁/);
});

test("IconeObservacaoTarefa leva ao mesmo detalhe de tarefa que o título (/tarefas/$id)", () => {
  assert.match(iconeObservacao, /to="\/tarefas\/\$id"/);
});

test("IconeObservacaoTarefa tem rótulo acessível, sem expor a observação inteira", () => {
  assert.match(iconeObservacao, /aria-label="Ver tarefa com observações"/);
});

test("a listagem de Tarefas usa TaskLink (título clicável) e IconeObservacaoTarefa lado a lado, sem nova coluna", () => {
  assert.match(tarefas, /<TaskLink taskId=\{t\.id\}/);
  assert.match(
    tarefas,
    /<IconeObservacaoTarefa taskId=\{t\.id\} observacoes=\{t\.observacoes\} \/>/,
  );
  // Nenhum cabeçalho de coluna nova só para observação.
  const cabecalhos = tarefas.match(/<TableHead[\s\S]*?<\/TableHeader>/);
  assert.ok(cabecalhos, "cabeçalho da tabela precisa continuar identificável");
  assert.doesNotMatch(cabecalhos![0], /Observaç/i);
});

test("o campo observacoes já vem na query da listagem — olho não pode disparar fetch por linha", () => {
  // Mesma string literal do .select() principal: id,titulo,tipo,...,observacoes,... —
  // confirma que observacoes está no MESMO select da listagem, não numa query à parte.
  assert.ok(
    tarefas.includes("data_vencimento,prioridade,status,observacoes,concluida_em"),
    "observacoes precisa estar no mesmo select() da listagem, nunca numa query própria",
  );
});

test("a linha da tabela (TableRow) nunca virou um link — só título e olho navegam", () => {
  const linha = tarefas.match(/pagedOrdenada\.map\(\(t\) => \(\s*<TableRow[^>]*>/);
  assert.ok(linha, "a linha da listagem precisa continuar localizável");
  assert.doesNotMatch(
    linha![0],
    /onClick/,
    "TableRow não pode ganhar onClick de navegação — quebraria checkbox/menu/conclusão",
  );
});

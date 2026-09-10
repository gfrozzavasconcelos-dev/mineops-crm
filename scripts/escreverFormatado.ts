// ---------------------------------------------------------------------------
// Escrita de artefato gerado JÁ FORMATADO pelo Prettier.
//
// POR QUE ESTE HELPER EXISTE (auditoria técnica, 2026-09-10): os 5 scripts
// `sync:extension-*` regeneram blocos marcados de
// `LinkedIn Profile Extension/linkedin-utils.js` (+ os JSON de `shared/`).
// O ESLint deste repo aplica `eslint-plugin-prettier` a TODOS os arquivos que
// analisa — inclusive o `.js` da extensão (ver eslint.config.js, o plugin
// entra no fim sem filtro de `files`). Como os geradores emitiam array
// multi-linha e chave de objeto entre aspas (`"Português": "..."`), formas que
// o Prettier reescreve, a dupla gerador↔formatador ficava em PING-PONG
// permanente:
//
//   npm run sync:*     -> reintroduz o estilo do gerador
//   npx prettier -w    -> reescreve para o estilo do Prettier
//   npm run lint       -> vermelho enquanto o gerador vencesse por último
//
// Formatar o arquivo gerado "na mão" depois de cada sync não resolve: o drift
// volta no próximo sync. Reproduzir o estilo do Prettier dentro do gerador
// também não: a quebra exata de uma string de ~280 caracteres é decisão do
// Prettier, não algo para imitar por concatenação.
//
// A correção é o gerador DELEGAR a formatação ao próprio Prettier, com a
// configuração do repositório (`.prettierrc`), logo antes de gravar. Assim o
// artefato nasce no formato final: `sync` e `lint` convergem para o mesmo
// texto e a ordem em que rodam deixa de importar (idempotência real, coberta
// por `mensagensSync.test.ts` e pelo teste de formatação determinística).
// ---------------------------------------------------------------------------
import { writeFileSync } from "node:fs";
import { format, resolveConfig } from "prettier";

/**
 * Formata `conteudo` como o artefato de `caminho` ficaria no disco — mesma
 * configuração do Prettier do repositório, parser inferido pela extensão.
 * Se o Prettier não souber formatar aquele tipo de arquivo, devolve o
 * conteúdo original (nunca falha por causa de formatação).
 *
 * Exportado separado de `escreverFormatado` porque os testes de sync precisam
 * do TEXTO ESPERADO sem gravar nada — e a conta de "qual é o texto esperado"
 * tem que ser a MESMA que o gerador usa, nunca uma segunda cópia que possa
 * divergir (é justamente o tipo de divergência que estes testes existem para
 * pegar).
 */
export async function formatarComoArtefato(caminho: string, conteudo: string): Promise<string> {
  const opcoes = await resolveConfig(caminho);
  try {
    return await format(conteudo, { ...opcoes, filepath: caminho });
  } catch (erro) {
    console.warn(
      `[formatarComoArtefato] Prettier não formatou ${caminho} (usando o conteúdo original):`,
      erro instanceof Error ? erro.message : erro,
    );
    return conteudo;
  }
}

/** `formatarComoArtefato` + gravação — o que os `sync:extension-*` usam. */
export async function escreverFormatado(caminho: string, conteudo: string): Promise<void> {
  writeFileSync(caminho, await formatarComoArtefato(caminho, conteudo), "utf8");
}

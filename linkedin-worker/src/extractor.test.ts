import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validarPagina,
  esperarCardsEstabilizar,
  coletarEmpresa,
  EXTRACTOR_VERSION,
  type PaginaExtracao,
} from "./extractor";

/** Página fake em memória — nunca abre navegador nenhum. `roteiro` controla
 * o que cada chamada de `contarPerfisRenderizados`/`clicarCarregarMais`
 * devolve, na ordem em que a orquestração as chama. */
function criarPaginaFake(opts: {
  urlInicial?: string;
  tamanhoCorpo?: number;
  contagens?: number[]; // uma entrada por chamada de contarPerfisRenderizados
  cliques?: boolean[]; // uma entrada por chamada de clicarCarregarMais
  cartoes?: Array<{ nome: string; cargo: string; href: string }>;
}): PaginaExtracao & { chamadasGoto: string[] } {
  const contagens = [...(opts.contagens ?? [0])];
  const cliques = [...(opts.cliques ?? [false])];
  const chamadasGoto: string[] = [];
  let urlAtual = opts.urlInicial ?? "https://www.linkedin.com/company/acme/people/";

  return {
    chamadasGoto,
    url: () => urlAtual,
    goto: async (url) => {
      urlAtual = url;
      chamadasGoto.push(url);
    },
    waitForTimeout: async () => {},
    clicarCarregarMais: async () => (cliques.length > 1 ? cliques.shift()! : cliques[0]),
    contarPerfisRenderizados: async () =>
      contagens.length > 1 ? contagens.shift()! : contagens[0],
    tamanhoDoCorpo: async () => opts.tamanhoCorpo ?? 5000,
    extrairCartoesRenderizados: async () => opts.cartoes ?? [],
  };
}

test("validarPagina: reconhece login/authwall/página inválida/ok", async () => {
  assert.equal(
    await validarPagina(criarPaginaFake({ urlInicial: "https://www.linkedin.com/login" })),
    "login",
  );
  assert.equal(
    await validarPagina(criarPaginaFake({ urlInicial: "https://www.linkedin.com/authwall?x=1" })),
    "authwall",
  );
  assert.equal(await validarPagina(criarPaginaFake({ tamanhoCorpo: 10 })), "pagina_invalida");
  assert.equal(await validarPagina(criarPaginaFake({ tamanhoCorpo: 5000 })), "ok");
});

test("esperarCardsEstabilizar: declara estável só depois de confirmações consecutivas sem crescimento", async () => {
  const pagina = criarPaginaFake({ contagens: [5, 5, 5, 5, 5, 5, 5] });
  const resultado = await esperarCardsEstabilizar(pagina, { timeoutMs: 60_000 });
  assert.equal(resultado.estavel, true);
  assert.equal(resultado.total, 5);
});

test("esperarCardsEstabilizar: nunca declara estável enquanto a contagem ainda está crescendo", async () => {
  let contador = 0;
  const pagina: PaginaExtracao = {
    url: () => "https://x",
    goto: async () => {},
    waitForTimeout: async () => {},
    clicarCarregarMais: async () => false,
    contarPerfisRenderizados: async () => ++contador, // sempre cresce, nunca repete
    tamanhoDoCorpo: async () => 5000,
    extrairCartoesRenderizados: async () => [],
  };
  const resultado = await esperarCardsEstabilizar(pagina, { timeoutMs: 10 });
  assert.equal(resultado.estavel, false, "contagem sempre crescendo nunca deveria estabilizar");
});

test("esperarCardsEstabilizar: respeita o sinal de cancelamento (nunca espera até o timeout)", async () => {
  const sinal = { cancelado: true };
  const pagina = criarPaginaFake({ contagens: [1] });
  const resultado = await esperarCardsEstabilizar(pagina, { timeoutMs: 60_000, sinal });
  assert.equal(resultado.estavel, false);
});

test("coletarEmpresa: caminho feliz — extrai, normaliza e marca extractorVersion", async () => {
  const pagina = criarPaginaFake({
    contagens: [2, 2, 2, 2, 2, 2, 2],
    cliques: [false],
    cartoes: [
      { nome: "Ana Silva", cargo: "Gerente", href: "https://www.linkedin.com/in/ana-silva/" },
      {
        nome: "Bruno Costa",
        cargo: "Analista",
        href: "https://www.linkedin.com/in/bruno-costa?trk=x",
      },
    ],
  });
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://www.linkedin.com/company/acme",
    keywords: [],
  });
  assert.equal(resultado.parcial, false);
  assert.equal(resultado.leads.length, 2);
  assert.equal(resultado.extractorVersion, EXTRACTOR_VERSION);
});

test("coletarEmpresa: linkedinUrl/slug preservam o hífen real do perfil (bug corrigido — não reaproveitar a chaveComparacao agressiva)", async () => {
  const pagina = criarPaginaFake({
    contagens: [1, 1, 1, 1, 1, 1, 1],
    cliques: [false],
    cartoes: [
      { nome: "Ana Silva", cargo: "Gerente", href: "https://www.linkedin.com/in/ana-silva/" },
    ],
  });
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://www.linkedin.com/company/acme",
    keywords: [],
  });
  assert.equal(resultado.leads.length, 1);
  assert.equal(
    resultado.leads[0].slug,
    "ana-silva",
    "slug deveria preservar o hífen real, nunca a chave agressiva sem hífen",
  );
  assert.equal(
    resultado.leads[0].linkedinUrl,
    "https://www.linkedin.com/in/ana-silva",
    "linkedinUrl deveria ser uma URL válida, nunca a chaveComparacao",
  );
});

test("coletarEmpresa: dedupe por slug entre passadas de keywords diferentes — mesmo perfil não duplica", async () => {
  let chamada = 0;
  const pagina: PaginaExtracao = {
    url: () => "https://www.linkedin.com/company/acme/people/",
    goto: async () => {
      chamada++;
    },
    waitForTimeout: async () => {},
    clicarCarregarMais: async () => false,
    contarPerfisRenderizados: async () => 1,
    tamanhoDoCorpo: async () => 5000,
    extrairCartoesRenderizados: async () => [
      { nome: "Ana Silva", cargo: "Gerente", href: "https://www.linkedin.com/in/ana-silva/" },
    ],
  };
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://www.linkedin.com/company/acme",
    keywords: ["gerente", "diretor"],
  });
  assert.equal(chamada, 2, "deveria navegar uma vez por keyword");
  assert.equal(resultado.leads.length, 1, "o mesmo slug em duas keywords não deveria duplicar");
});

test("coletarEmpresa: login wall interrompe a coleta inteira e marca parcial:true/motivoParcial:'LOGIN' — nunca insiste", async () => {
  let chamadas = 0;
  const pagina: PaginaExtracao = {
    url: () => "https://www.linkedin.com/login",
    goto: async () => {
      chamadas++;
    },
    waitForTimeout: async () => {},
    clicarCarregarMais: async () => false,
    contarPerfisRenderizados: async () => 0,
    tamanhoDoCorpo: async () => 5000,
    extrairCartoesRenderizados: async () => [],
  };
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://x",
    keywords: ["a", "b", "c"],
  });
  assert.equal(resultado.parcial, true);
  assert.equal(resultado.motivoParcial, "LOGIN");
  assert.equal(chamadas, 1, "não deveria tentar as outras keywords depois de um login wall");
});

test("coletarEmpresa: teto de cliques atingido nunca falha silenciosamente — marca parcial com o que já coletou", async () => {
  const pagina = criarPaginaFake({
    contagens: Array.from({ length: 50 }, (_, i) => i), // sempre "cresce" -> nunca estabiliza sozinho
    cliques: [true, true, true],
    cartoes: [
      { nome: "Ana Silva", cargo: "Gerente", href: "https://www.linkedin.com/in/ana-silva/" },
    ],
  });
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://x",
    keywords: [],
    maxCliques: 2,
    timeoutPorEtapaMs: 5,
  });
  assert.equal(resultado.parcial, true);
  assert.ok(["TIMEOUT", "TETO_SEGURANCA"].includes(resultado.motivoParcial ?? ""));
  assert.equal(
    resultado.leads.length,
    1,
    "resultado parcial ainda deveria trazer o que já foi extraído, nunca vazio por trás de um erro",
  );
});

test("coletarEmpresa: cancelamento é checado entre etapas — nunca deixa o job continuar depois de cancelado", async () => {
  const sinal = { cancelado: false };
  const pagina: PaginaExtracao = {
    url: () => "https://www.linkedin.com/company/acme/people/",
    goto: async () => {
      sinal.cancelado = true; // cancela assim que a primeira navegação acontece
    },
    waitForTimeout: async () => {},
    clicarCarregarMais: async () => false,
    contarPerfisRenderizados: async () => 0,
    tamanhoDoCorpo: async () => 5000,
    extrairCartoesRenderizados: async () => [],
  };
  const resultado = await coletarEmpresa(pagina, {
    empresaUrl: "https://x",
    keywords: ["a", "b"],
    sinal,
  });
  assert.equal(resultado.parcial, true);
  assert.equal(resultado.motivoParcial, "CANCELADO");
});

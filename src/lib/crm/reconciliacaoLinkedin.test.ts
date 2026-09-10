import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classificarRegistrosReconciliacaoLinkedin,
  posicaoRelativaAConectado,
  elegivelParaCorrecaoAutomatica,
  type RegistroConexaoExterna,
  type CandidatoContatoLinkedin,
} from "./reconciliacaoLinkedin";

function candidato(
  over: Partial<CandidatoContatoLinkedin> & { id: string },
): CandidatoContatoLinkedin {
  return {
    nome: "Fulano",
    status: "Não conectado",
    linkedin: null,
    linkedinNormalizado: null,
    ...over,
  };
}
function registro(
  over: Partial<RegistroConexaoExterna> & { idExterno: string },
): RegistroConexaoExterna {
  return { nome: "Fulano", url: "https://www.linkedin.com/in/fulano/", ...over };
}

test("match seguro por URL exata — resolve a um único contato do CRM", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [
      registro({
        idExterno: "1",
        nome: "João Silva",
        url: "https://www.linkedin.com/in/joao-silva/",
      }),
    ],
    [
      candidato({
        id: "c1",
        nome: "João Silva",
        linkedinNormalizado: "https://www.linkedin.com/in/joao-silva/",
      }),
    ],
  );
  assert.equal(r.classificacao, "match_seguro");
  assert.equal(r.contatoId, "c1");
  assert.equal(r.nomeDivergente, false);
  assert.ok(elegivelParaCorrecaoAutomatica(r));
});

test("match seguro por chave de comparação (acento/pontuação equivalente) quando não há URL idêntica", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [
      registro({
        idExterno: "1",
        nome: "Jose Henrique",
        url: "https://www.linkedin.com/in/jos%C3%A9-henrique/",
      }),
    ],
    [
      candidato({
        id: "c1",
        nome: "José Henrique",
        linkedinNormalizado: "https://www.linkedin.com/in/jose-henrique/",
      }),
    ],
  );
  assert.equal(r.classificacao, "match_seguro");
  assert.equal(r.contatoId, "c1");
});

test("conexão externa SEM evidência de convite enviado no CRM (contato não existe) — categoria C, nunca cria contato", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [registro({ idExterno: "1", url: "https://www.linkedin.com/in/ninguem-cadastrado/" })],
    [candidato({ id: "c1", linkedinNormalizado: "https://www.linkedin.com/in/outra-pessoa/" })],
  );
  assert.equal(r.classificacao, "nao_encontrado");
  assert.equal(r.contatoId, null);
});

test("URL inválida no registro externo — nunca quebra, classifica como não encontrado", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [registro({ idExterno: "1", url: "não é uma url" })],
    [candidato({ id: "c1", linkedinNormalizado: "https://www.linkedin.com/in/joao/" })],
  );
  assert.equal(r.classificacao, "nao_encontrado");
});

test("ambíguo: nenhum candidato bate por URL EXATA, mas dois candidatos DIFERENTES batem pela mesma chave de comparação agressiva (acento/hífen) — nunca escolhe um sozinho", () => {
  // query: "joão-da-silva" (com acento) não bate exatamente com nenhum dos dois
  // candidatos abaixo, mas os três reduzem à MESMA chave "joaodasilva".
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [registro({ idExterno: "1", url: "https://www.linkedin.com/in/jo%C3%A3o-da-silva/" })],
    [
      candidato({ id: "c1", linkedinNormalizado: "https://www.linkedin.com/in/joao-da-silva/" }),
      candidato({ id: "c2", linkedinNormalizado: "https://www.linkedin.com/in/joao-dasilva/" }),
    ],
  );
  assert.equal(r.classificacao, "ambiguo");
  assert.equal(r.contatoId, null);
  assert.deepEqual(new Set(r.candidatos), new Set(["c1", "c2"]));
});

test("deduplicação: MESMO slug canônico cadastrado em DOIS contatos do CRM — categoria 'duplicidade_crm', nunca corrige automaticamente nenhum dos dois", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [registro({ idExterno: "1", url: "https://www.linkedin.com/in/joao-silva/" })],
    [
      candidato({
        id: "c1",
        nome: "João Silva",
        linkedinNormalizado: "https://www.linkedin.com/in/joao-silva/",
      }),
      candidato({
        id: "c2",
        nome: "João Silva (duplicado)",
        linkedinNormalizado: "https://www.linkedin.com/in/joao-silva/",
      }),
    ],
  );
  assert.equal(r.classificacao, "duplicidade_crm");
  assert.equal(r.contatoId, null);
  assert.deepEqual(new Set(r.candidatos), new Set(["c1", "c2"]));
  assert.ok(!elegivelParaCorrecaoAutomatica(r));
});

test("match por URL exata mas nome MUITO divergente do CRM — sinalizado, nunca elegível para correção automática (possível URL errada no cadastro)", () => {
  const [r] = classificarRegistrosReconciliacaoLinkedin(
    [
      registro({
        idExterno: "1",
        nome: "Solange Jaqueline Garay",
        url: "https://www.linkedin.com/in/solange-garay/",
      }),
    ],
    [
      candidato({
        id: "c1",
        nome: "Cemex México",
        linkedinNormalizado: "https://www.linkedin.com/in/solange-garay/",
      }),
    ],
  );
  assert.equal(r.classificacao, "match_seguro");
  assert.equal(r.nomeDivergente, true);
  assert.ok(
    !elegivelParaCorrecaoAutomatica(r),
    "nome totalmente diferente nunca deve ser elegível para correção automática, mesmo com URL batendo",
  );
});

test("posicaoRelativaAConectado: contato atualmente 'Convite enviado' está ANTES de Conectado — candidato a correção", () => {
  assert.equal(posicaoRelativaAConectado("Convite enviado"), "anterior");
});

test("posicaoRelativaAConectado: contato atualmente 'Não conectado' está ANTES de Conectado — candidato a correção", () => {
  assert.equal(posicaoRelativaAConectado("Não conectado"), "anterior");
});

test("posicaoRelativaAConectado: contato JÁ 'Conectado' — mantém como está", () => {
  assert.equal(posicaoRelativaAConectado("Conectado"), "ja_conectado");
});

test("posicaoRelativaAConectado: contato em 'Em nutrição' (posterior) já avançou — nunca regride, conta como conexão aceita", () => {
  assert.equal(posicaoRelativaAConectado("Em nutrição"), "posterior");
});

test("posicaoRelativaAConectado: contato em 'Em agendamento' (posterior) — mesmo tratamento de avanço", () => {
  assert.equal(posicaoRelativaAConectado("Em agendamento"), "posterior");
});

test("posicaoRelativaAConectado: 'Agendado'/'Em proposta'/'Ganho' — todos posteriores a Conectado", () => {
  assert.equal(posicaoRelativaAConectado("Agendado"), "posterior");
  assert.equal(posicaoRelativaAConectado("Em proposta"), "posterior");
  assert.equal(posicaoRelativaAConectado("Ganho"), "posterior");
});

test("posicaoRelativaAConectado: 'Perdido' é categoria própria — nunca decidido automaticamente sem olhar o histórico (a tarefa exige diagnóstico manual, nunca reversão automática de status)", () => {
  assert.equal(posicaoRelativaAConectado("Perdido"), "perdido");
});

test("posicaoRelativaAConectado: literal legado fora da régua oficial (ex.: 'E-mail enviado') nunca é tratado como 'anterior' por adivinhação — fica em 'status_nao_reconhecido'", () => {
  assert.equal(posicaoRelativaAConectado("E-mail enviado"), "status_nao_reconhecido");
});

test("elegivelParaCorrecaoAutomatica: apenas match_seguro sem nome divergente é elegível — ambíguo/duplicidade/não encontrado nunca são", () => {
  const registros = [
    registro({ idExterno: "1", url: "https://www.linkedin.com/in/existe/" }),
    registro({ idExterno: "2", url: "https://www.linkedin.com/in/nao-existe/" }),
  ];
  const [seguro, naoEncontrado] = classificarRegistrosReconciliacaoLinkedin(registros, [
    candidato({
      id: "c1",
      nome: "Fulano",
      linkedinNormalizado: "https://www.linkedin.com/in/existe/",
    }),
  ]);
  assert.ok(elegivelParaCorrecaoAutomatica(seguro));
  assert.ok(!elegivelParaCorrecaoAutomatica(naoEncontrado));
});

test("nunca faz merge nem escreve nada sozinho — a função é pura, devolve só classificação (a decisão de escrever é do chamador)", () => {
  const resultados = classificarRegistrosReconciliacaoLinkedin(
    [registro({ idExterno: "1", url: "https://www.linkedin.com/in/joao/" })],
    [candidato({ id: "c1", linkedinNormalizado: "https://www.linkedin.com/in/joao/" })],
  );
  assert.equal(typeof resultados, "object");
  assert.ok(Array.isArray(resultados));
});

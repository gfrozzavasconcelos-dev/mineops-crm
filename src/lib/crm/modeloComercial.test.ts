// ---------------------------------------------------------------------------
// Testes do modelo comercial derivado (src/lib/crm/modeloComercial.ts).
//
// Cobrem os critérios de aceitação: convite, aceite, apresentação (quem/quando),
// follow-up, abordagem (quem/quando), resposta, última interação, situação,
// próxima ação, prazo, responsável — e, principalmente, o que o modelo NÃO pode
// afirmar sem evidência.
//
// Rodar: npx tsx --test src/lib/crm/modeloComercial.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  derivarModeloComercial,
  derivarMarcosJornada,
  reconhecerEventoComercial,
  acoesSugeridas,
  contatoPertenceVisao,
  canonizarTipoInteracao,
  rotuloTipoInteracao,
  type InteracaoModelo,
} from "./modeloComercial";
import { TIPOS_EVENTO_COMERCIAL, TIPO_INTERACAO } from "./constants";

const ANA = "resp-ana";
const BRUNO = "resp-bruno";

function ev(tipo: string, data: string, extra: Partial<InteracaoModelo> = {}): InteracaoModelo {
  return { tipo, data, ...extra };
}

// ---------------------------------------------------------------------------
// Vocabulário
// ---------------------------------------------------------------------------

test("os eventos do modelo estão nos seletores de tipo de interação", () => {
  for (const t of TIPOS_EVENTO_COMERCIAL) {
    assert.ok((TIPO_INTERACAO as readonly string[]).includes(t), `${t} deveria estar no seletor`);
  }
});

test("reconhecerEventoComercial aceita canônico, rótulo e alias — sempre devolvendo o canônico", () => {
  // O valor GRAVADO é snake_case; rótulo e grafias antigas são só leitura.
  assert.equal(reconhecerEventoComercial("apresentacao_enviada"), "apresentacao_enviada");
  assert.equal(
    reconhecerEventoComercial("Mensagem de apresentação enviada"),
    "apresentacao_enviada",
  );
  assert.equal(
    reconhecerEventoComercial("mensagem de apresentacao enviada"),
    "apresentacao_enviada",
  );
  assert.equal(reconhecerEventoComercial("APRESENTAÇÃO ENVIADA"), "apresentacao_enviada");
  assert.equal(reconhecerEventoComercial(null), null);
});

test("tipo genérico legado não é reconhecido como evento do modelo", () => {
  assert.equal(reconhecerEventoComercial("Mensagem LinkedIn"), null);
  assert.equal(reconhecerEventoComercial("Proposta"), null);
  assert.equal(reconhecerEventoComercial("Outro"), null);
});

test("canonizarTipoInteracao devolve o canônico e preserva registro livre", () => {
  assert.equal(
    canonizarTipoInteracao("Abordagem comercial enviada"),
    "abordagem_comercial_enviada",
  );
  assert.equal(
    canonizarTipoInteracao("abordagem_comercial_enviada"),
    "abordagem_comercial_enviada",
  );
  // Texto livre não reconhecido nunca é descartado nem forçado num evento.
  assert.equal(canonizarTipoInteracao("Conversa no evento X"), "Conversa no evento X");
  assert.equal(canonizarTipoInteracao(null), "");
});

test("rotuloTipoInteracao exibe o rótulo humano de canônico e de legado", () => {
  assert.equal(rotuloTipoInteracao("apresentacao_enviada"), "Mensagem de apresentação enviada");
  assert.equal(rotuloTipoInteracao("Mensagem LinkedIn"), "Mensagem LinkedIn");
  assert.equal(rotuloTipoInteracao(null), "—");
});

test("nenhuma interação antiga é reescrita: normalização é só de LEITURA", () => {
  // Um registro gravado com o rótulo antigo continua sendo entendido, e
  // canonizar não muda o que já está no banco — só o que será gravado a seguir.
  const antiga = { tipo: "Mensagem de apresentação enviada", data: "2026-07-02" };
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [antiga]);
  assert.equal(m.apresentacao.ocorreu, true);
  assert.equal(antiga.tipo, "Mensagem de apresentação enviada", "o objeto de origem não é mutado");
});

test("os 12 eventos canônicos são todos snake_case, sem acento", () => {
  for (const t of TIPOS_EVENTO_COMERCIAL) {
    assert.match(t, /^[a-z][a-z0-9_]*$/, `"${t}" não é snake_case puro`);
  }
});

test("reunião (agendada ou realizada) comprova abordagem comercial", () => {
  for (const tipo of ["reuniao_agendada", "reuniao_realizada"]) {
    const m = derivarModeloComercial({ status: "Conectado" }, [ev(tipo, "2026-07-09")]);
    assert.equal(m.abordagem.ocorreu, true, `${tipo} deveria comprovar abordagem`);
  }
});

test("material, e-mail e ligação nunca afirmam abordagem DIRETA, mas contam para o binário 'abordado' (houve comunicação)", () => {
  for (const tipo of ["material_enviado", "email_enviado", "ligacao_realizada"]) {
    const m = derivarModeloComercial({ status: "Conectado" }, [ev(tipo, "2026-07-09")]);
    assert.equal(m.abordagem.ocorreu, false, `${tipo} não pode afirmar abordagem direta`);
    assert.equal(m.abordado, true, `${tipo} deveria contar como evidência de comunicação`);
  }
});

// ---------------------------------------------------------------------------
// REGRA FUNDAMENTAL: apresentação não é abordagem
// ---------------------------------------------------------------------------

test("apresentação registrada NÃO gera abordagem comercial", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("conexao_aceita", "2026-07-01"),
    ev("apresentacao_enviada", "2026-07-02", {
      responsavel_id: ANA,
      canal: "LinkedIn",
    }),
  ]);
  assert.equal(m.apresentacao.ocorreu, true);
  assert.equal(m.abordagem.ocorreu, false);
  assert.equal(m.situacao, "Sem abordagem comercial");
  // Apresentação É evidência objetiva de comunicação — conta no binário.
  assert.equal(m.abordado, true);
});

test("apresentação responde QUEM enviou e QUANDO", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02", {
      responsavel_id: ANA,
      canal: "LinkedIn",
    }),
  ]);
  assert.equal(m.apresentacao.em, "2026-07-02");
  assert.equal(m.apresentacao.responsavelId, ANA);
  assert.equal(m.apresentacao.canal, "LinkedIn");
  assert.equal(m.apresentacao.origem, "evento");
});

test("abordagem comercial registrada responde QUEM abordou e QUANDO, e muda a situação", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02", { responsavel_id: ANA }),
    ev("abordagem_comercial_enviada", "2026-07-20", { responsavel_id: BRUNO }),
  ]);
  assert.equal(m.abordagem.ocorreu, true);
  assert.equal(m.abordagem.em, "2026-07-20");
  assert.equal(m.abordagem.responsavelId, BRUNO);
  // O status legado ainda dizia "1º MENSAGEM ENVIADA"; o evento tem precedência.
  assert.equal(m.situacao, "Abordado");
  assert.equal(m.situacaoOrigem, "evento");
});

// ---------------------------------------------------------------------------
// Nunca inventar data nem responsável
// ---------------------------------------------------------------------------

test("sem interação, o status sustenta o FATO mas nunca a data nem o responsável", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA", responsavel_id: ANA }, []);
  assert.equal(m.apresentacao.ocorreu, true);
  assert.equal(m.apresentacao.origem, "status");
  assert.equal(m.apresentacao.em, null, "não pode inventar data");
  assert.equal(m.apresentacao.responsavelId, null, "não pode inventar responsável da apresentação");
  // O responsável do CONTATO continua disponível para a próxima ação — outro campo.
  assert.equal(m.proximaAcao.responsavelId, ANA);
});

test("'Não conectado' não afirma convite algum", () => {
  const m = derivarModeloComercial({ status: "Não conectado" }, []);
  assert.equal(m.conexao.estado, "nao_convidado");
  assert.equal(m.conexao.convite.ocorreu, false);
  assert.equal(m.conexao.convite.origem, "ausente");
});

// ---------------------------------------------------------------------------
// 1º MENSAGEM ENVIADA — tratamento aprovado
// ---------------------------------------------------------------------------

test("'1º MENSAGEM ENVIADA' = conectado + apresentação enviada + sem abordagem", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, []);
  assert.equal(m.conexao.estado, "conectado");
  assert.equal(m.apresentacao.ocorreu, true);
  assert.equal(m.abordagem.ocorreu, false);
  assert.equal(m.situacao, "Sem abordagem comercial");
});

test("'1º MENSAGEM ENVIADA' nunca é tratado como sem comunicação", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, []);
  assert.notEqual(m.apresentacao.ocorreu, false);
});

// ---------------------------------------------------------------------------
// 2º MENSAGEM ENVIADA — três caminhos
// ---------------------------------------------------------------------------

test("'2º MENSAGEM ENVIADA' sem evidência = follow-up da apresentação, sem abordagem", () => {
  const m = derivarModeloComercial({ status: "2º MENSAGEM ENVIADA" }, []);
  assert.equal(m.followUpApresentacao.ocorreu, true);
  assert.equal(m.abordagem.ocorreu, false);
  assert.equal(m.situacao, "Sem abordagem comercial");
  // Legado "2º MENSAGEM ENVIADA" já é evidência de comunicação por si só.
  assert.equal(m.abordado, true);
});

test("'2º MENSAGEM ENVIADA' COM evento de abordagem vira abordado", () => {
  const m = derivarModeloComercial({ status: "2º MENSAGEM ENVIADA" }, [
    ev("abordagem_comercial_enviada", "2026-07-10", { responsavel_id: ANA }),
  ]);
  assert.equal(m.abordagem.ocorreu, true);
  assert.equal(m.situacao, "Abordado");
  assert.equal(m.abordado, true);
});

test("'2º MENSAGEM ENVIADA' com follow-up explícito da apresentação continua sem abordagem direta, mas conta como comunicação", () => {
  const m = derivarModeloComercial({ status: "2º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-01"),
    ev("follow_up_apresentacao_enviado", "2026-07-08"),
  ]);
  assert.equal(m.followUpApresentacao.ocorreu, true);
  assert.equal(m.abordagem.ocorreu, false);
  assert.equal(m.abordado, true, "apresentação enviada já é evidência objetiva de comunicação");
});

// ---------------------------------------------------------------------------
// Interação genérica/legada
// ---------------------------------------------------------------------------

test("interação genérica 'Mensagem LinkedIn' não afirma apresentação nem abordagem", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, [
    ev("Mensagem LinkedIn", "2026-07-05"),
  ]);
  assert.equal(m.apresentacao.ocorreu, false);
  assert.equal(m.abordagem.ocorreu, false);
  assert.equal(m.abordado, true, "houve mensagem, mesmo sem saber o teor exato — conta no binário");
});

test("'Reunião'/'Proposta' só acontecem depois de abordagem — então a comprovam", () => {
  for (const tipo of ["Reunião", "Demonstração", "Proposta"]) {
    const m = derivarModeloComercial({ status: "Conectado" }, [
      ev(tipo, "2026-07-09", { responsavel_id: ANA }),
    ]);
    assert.equal(m.abordagem.ocorreu, true, `${tipo} deveria comprovar abordagem`);
    assert.equal(m.abordagem.responsavelId, ANA);
  }
});

test("resultado 'Respondeu' em interação genérica conta como resposta", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("Mensagem LinkedIn", "2026-07-05", { resultado: "Respondeu" }),
  ]);
  assert.equal(m.resposta.ocorreu, true);
});

// ---------------------------------------------------------------------------
// Conexão e verificações
// ---------------------------------------------------------------------------

test("aceite registrado responde QUANDO aceitou", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, [
    ev("convite_enviado", "2026-06-01", { responsavel_id: ANA }),
    ev("conexao_aceita", "2026-06-04"),
  ]);
  assert.equal(m.conexao.estado, "conectado");
  assert.equal(m.conexao.convite.em, "2026-06-01");
  assert.equal(m.conexao.convite.responsavelId, ANA);
  assert.equal(m.conexao.aceite.em, "2026-06-04");
});

test("duas verificações sem aceite encerram a cadência (sem ação automática) — teto da família convite é 2 desde 2026-08-14", () => {
  const m = derivarModeloComercial({ status: "Não aceitou", verificacoes_convite: 2 }, []);
  assert.equal(m.conexao.estado, "sem_aceite_encerrado");
  assert.deepEqual(acoesSugeridas(m), [], "não pode gerar nova atividade automática");
});

test("uma verificação ainda mantém a cadência ativa (família convite, teto 2)", () => {
  const m = derivarModeloComercial({ status: "Não aceitou", verificacoes_convite: 1 }, []);
  assert.equal(m.conexao.estado, "nao_aceitou");
  assert.deepEqual(acoesSugeridas(m), ["Verificar aceite"]);
});

// Bug real corrigido nesta tarefa: a verificação de aceite NUNCA muda o
// status do contato (montarPatchVerificacaoAceite) — no fluxo real, quem
// esgota as verificações continua com status "Convite enviado", nunca passa
// a "Não aceitou" (legado, só existe em dado antigo pré-contador). Antes
// desta correção, `estado` só checava o teto quando status === "Não
// aceitou", então um contato "Convite enviado" com verificacoes >= teto
// ficava para sempre como "convite_enviado" — acoesSugeridas continuava
// sugerindo "Verificar aceite" para um contato já em "Verificações sem
// aceite".
test("'Convite enviado' com verificações no teto também reconhece sem_aceite_encerrado (bug real corrigido)", () => {
  const m = derivarModeloComercial({ status: "Convite enviado", verificacoes_convite: 2 }, []);
  assert.equal(m.conexao.estado, "sem_aceite_encerrado");
  assert.deepEqual(acoesSugeridas(m), []);
});

test("'Convite enviado' com 1 verificação (ainda ativa) continua 'convite_enviado', nunca 'sem_aceite_encerrado'", () => {
  const m = derivarModeloComercial({ status: "Convite enviado", verificacoes_convite: 1 }, [
    ev("convite_enviado", "2026-08-01"),
  ]);
  assert.equal(m.conexao.estado, "convite_enviado");
  assert.deepEqual(acoesSugeridas(m), ["Verificar aceite"]);
});

test("uma contagem alta de verificações não vaza para outros status (ex.: 'Perdido' nunca fica 'sem_aceite_encerrado')", () => {
  const m = derivarModeloComercial({ status: "Perdido", verificacoes_convite: 5 }, []);
  assert.notEqual(m.conexao.estado, "sem_aceite_encerrado");
});

test("aceite posterior tira o contato de 'sem aceite' e abre os dois caminhos", () => {
  const m = derivarModeloComercial({ status: "Conectado", verificacoes_convite: 2 }, [
    ev("conexao_aceita", "2026-08-01"),
  ]);
  assert.equal(m.conexao.estado, "conectado");
  assert.deepEqual(acoesSugeridas(m), [
    "Enviar mensagem de apresentação",
    "Enviar abordagem comercial",
  ]);
});

// ---------------------------------------------------------------------------
// Caminhos comerciais: o CRM nunca obriga a apresentação
// ---------------------------------------------------------------------------

test("CAMINHO DIRETO: conectado pode ir direto para abordagem comercial", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, [ev("conexao_aceita", "2026-07-01")]);
  assert.ok(acoesSugeridas(m).includes("Enviar abordagem comercial"));
});

test("CAMINHO PADRÃO: depois da apresentação, oferece verificar, follow-up e abordar", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02"),
  ]);
  assert.deepEqual(acoesSugeridas(m), [
    "Verificar resposta da apresentação",
    "Enviar follow-up da apresentação",
    "Enviar abordagem comercial",
  ]);
});

test("depois do follow-up da apresentação, a próxima etapa é avaliar/enviar abordagem", () => {
  const m = derivarModeloComercial({ status: "2º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02"),
    ev("follow_up_apresentacao_enviado", "2026-07-09"),
  ]);
  assert.deepEqual(acoesSugeridas(m), [
    "Avaliar abordagem comercial",
    "Enviar abordagem comercial",
  ]);
});

test("contato encerrado ou cliente não recebe ação sugerida", () => {
  for (const status of ["Perdido", "Cliente"]) {
    assert.deepEqual(acoesSugeridas(derivarModeloComercial({ status }, [])), []);
  }
});

// ---------------------------------------------------------------------------
// Última interação, próxima ação, prazo, responsável
// ---------------------------------------------------------------------------

test("última interação é a mais recente por data, não a última do array", () => {
  const m = derivarModeloComercial({ status: "Em conversa" }, [
    ev("resposta_recebida", "2026-07-30"),
    ev("apresentacao_enviada", "2026-07-02"),
  ]);
  assert.equal(m.ultimaInteracao?.em, "2026-07-30");
  // `tipo` sai exatamente como está no banco; quem exibe usa rotuloTipoInteracao.
  assert.equal(m.ultimaInteracao?.tipo, "resposta_recebida");
  assert.equal(rotuloTipoInteracao(m.ultimaInteracao?.tipo), "Resposta recebida");
});

test("eventos técnicos de execução de cadência (verificacao_aceite_executada/followup_reagendado) NUNCA viram 'última interação', mesmo sendo os mais recentes — são bookkeeping técnico, não um toque comercial", () => {
  const m = derivarModeloComercial({ status: "Convite enviado" }, [
    ev("resposta_recebida", "2026-07-30"),
    // Mais recentes que a resposta acima, mas técnicos — nunca deveriam
    // "vencer" na última interação.
    ev("verificacao_aceite_executada", "2026-08-20", {
      resultado: "Sem retorno — verificação 1 de 2",
    }),
    ev("followup_reagendado", "2026-08-25", { resultado: "Reagendado" }),
  ]);
  assert.equal(m.ultimaInteracao?.em, "2026-07-30");
  assert.equal(m.ultimaInteracao?.tipo, "resposta_recebida");
});

test("próxima ação, prazo e responsável saem do contato com precedência sobre a interação", () => {
  const m = derivarModeloComercial(
    { status: "1º MENSAGEM ENVIADA", proximo_followup: "2026-08-10", responsavel_id: ANA },
    [
      ev("apresentacao_enviada", "2026-07-02", {
        proxima_acao: "Verificar resposta",
        proximo_followup: "2026-07-09",
        responsavel_id: BRUNO,
      }),
    ],
  );
  assert.equal(m.proximaAcao.descricao, "Verificar resposta");
  assert.equal(m.proximaAcao.prazo, "2026-08-10", "prazo do contato manda");
  assert.equal(m.proximaAcao.responsavelId, ANA);
});

test("sem próxima ação em nenhuma fonte, os campos ficam nulos (nunca inventados)", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, []);
  assert.equal(m.proximaAcao.descricao, null);
  assert.equal(m.proximaAcao.prazo, null);
  assert.ok(contatoPertenceVisao(m, "sem-proxima-acao"));
});

// ---------------------------------------------------------------------------
// Visões dentro dos conectados
// ---------------------------------------------------------------------------

test("conectado sem mensagem aparece só na visão certa", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, [ev("conexao_aceita", "2026-07-01")]);
  assert.equal(contatoPertenceVisao(m, "conectados-sem-mensagem"), true);
  assert.equal(contatoPertenceVisao(m, "conectados-com-apresentacao"), false);
  assert.equal(contatoPertenceVisao(m, "conectados-abordados"), false);
  assert.equal(contatoPertenceVisao(m, "conectados-sem-abordagem"), true);
});

test("aguardando resposta da apresentação vs. da abordagem são visões distintas", () => {
  const soApresentou = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02"),
  ]);
  assert.equal(contatoPertenceVisao(soApresentou, "aguardando-resposta-apresentacao"), true);
  assert.equal(contatoPertenceVisao(soApresentou, "aguardando-resposta-abordagem"), false);

  const abordou = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02"),
    ev("abordagem_comercial_enviada", "2026-07-20"),
  ]);
  assert.equal(contatoPertenceVisao(abordou, "aguardando-resposta-abordagem"), true);
  assert.equal(contatoPertenceVisao(abordou, "aguardando-resposta-apresentacao"), false);
});

test("quem respondeu sai das duas filas de espera", () => {
  const m = derivarModeloComercial({ status: "Respondeu" }, [
    ev("abordagem_comercial_enviada", "2026-07-20"),
    ev("resposta_recebida", "2026-07-22"),
  ]);
  assert.equal(contatoPertenceVisao(m, "aguardando-resposta-abordagem"), false);
  assert.equal(m.situacao, "Em conversa");
});

// ---------------------------------------------------------------------------
// Robustez
// ---------------------------------------------------------------------------

test("interações fora de ordem, sem data ou nulas não derrubam a derivação", () => {
  const m = derivarModeloComercial({ status: "Conectado" }, [
    ev("abordagem_comercial_enviada", "2026-07-20"),
    ev("conexao_aceita", "2026-06-01"),
    { tipo: null, data: "" },
    { tipo: "Mensagem LinkedIn", data: "2026-06-15" },
  ] as InteracaoModelo[]);
  assert.equal(m.conexao.aceite.em, "2026-06-01");
  assert.equal(m.abordagem.em, "2026-07-20");
});

test("o mesmo evento repetido usa a ocorrência mais recente (idempotente por leitura)", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02", { responsavel_id: ANA }),
    ev("apresentacao_enviada", "2026-07-15", { responsavel_id: BRUNO }),
  ]);
  assert.equal(m.apresentacao.em, "2026-07-15");
  assert.equal(m.apresentacao.responsavelId, BRUNO);
});

// ---------------------------------------------------------------------------
// PORTFÓLIO — quatro fatos independentes (2026-08-05)
//
// Regra do negócio: pedir portfólio demonstra interesse comercial, mas NÃO é
// abordagem direta (quem propôs o próximo passo foi o contato). "Solicitado" e
// "enviado" são fatos diferentes, e solicitado-sem-envio é pendência.
// ---------------------------------------------------------------------------

test("portfólio solicitado é interesse do contato, NÃO abordagem comercial nossa", () => {
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("apresentacao_enviada", "2026-07-02"),
    ev("portfolio_solicitado", "2026-07-05"),
  ]);
  assert.equal(m.portfolio.solicitado.ocorreu, true);
  assert.equal(m.abordagem.ocorreu, false, "pedido de portfólio não é abordagem direta");
  // Pedir portfólio É uma resposta: o contato reagiu.
  assert.equal(m.resposta.ocorreu, true);
  assert.equal(m.situacao, "Em conversa", "quem respondeu está em conversa");
});

test("solicitado e enviado são fatos DIFERENTES", () => {
  const so = derivarModeloComercial({ status: "Respondeu" }, [
    ev("portfolio_solicitado", "2026-07-05"),
  ]);
  assert.equal(so.portfolio.solicitado.ocorreu, true);
  assert.equal(so.portfolio.enviado.ocorreu, false);

  const ambos = derivarModeloComercial({ status: "Respondeu" }, [
    ev("portfolio_solicitado", "2026-07-05"),
    ev("portfolio_enviado", "2026-07-06", { responsavel_id: ANA, canal: "E-mail" }),
  ]);
  assert.equal(ambos.portfolio.enviado.ocorreu, true);
  assert.equal(ambos.portfolio.enviado.em, "2026-07-06");
  assert.equal(ambos.portfolio.enviado.responsavelId, ANA);
  assert.equal(ambos.portfolio.enviado.canal, "E-mail");
});

test("portfólio PENDENTE: solicitado e não enviado", () => {
  const m = derivarModeloComercial({ status: "Respondeu" }, [
    ev("portfolio_solicitado", "2026-07-05"),
  ]);
  assert.equal(m.portfolio.pendente, true);
  assert.equal(m.portfolio.aguardandoRetorno, false);
  assert.ok(contatoPertenceVisao(m, "portfolio-pendente"));
  assert.ok(contatoPertenceVisao(m, "portfolio-solicitado"));
  assert.ok(!contatoPertenceVisao(m, "portfolio-enviado"));
});

test("portfólio pendente gera a ação de ENVIAR, com precedência sobre o resto", () => {
  const m = derivarModeloComercial({ status: "Respondeu" }, [
    ev("apresentacao_enviada", "2026-07-02"),
    ev("portfolio_solicitado", "2026-07-05"),
  ]);
  // Compromisso assumido com o contato vem antes de qualquer outra sugestão.
  assert.deepEqual(acoesSugeridas(m), ["Enviar portfólio"]);
});

test("portfólio enviado gera acompanhamento, não fica sem próxima ação", () => {
  const m = derivarModeloComercial({ status: "Respondeu" }, [
    ev("portfolio_solicitado", "2026-07-05"),
    ev("portfolio_enviado", "2026-07-06"),
  ]);
  assert.equal(m.portfolio.pendente, false);
  assert.equal(m.portfolio.aguardandoRetorno, true);
  assert.deepEqual(acoesSugeridas(m), [
    "Verificar retorno do portfólio",
    "Enviar follow-up do portfólio",
  ]);
  assert.ok(contatoPertenceVisao(m, "aguardando-retorno-portfolio"));
});

test("depois do follow-up do portfólio, só resta verificar o retorno", () => {
  const m = derivarModeloComercial({ status: "Respondeu" }, [
    ev("portfolio_solicitado", "2026-07-05"),
    ev("portfolio_enviado", "2026-07-06"),
    ev("follow_up_portfolio_enviado", "2026-07-13"),
  ]);
  assert.deepEqual(acoesSugeridas(m), ["Verificar retorno do portfólio"]);
});

test("retorno do portfólio recebido encerra a espera e conta como resposta", () => {
  const m = derivarModeloComercial({ status: "Em conversa" }, [
    ev("portfolio_enviado", "2026-07-06"),
    ev("retorno_portfolio_recebido", "2026-07-10"),
  ]);
  assert.equal(m.portfolio.aguardandoRetorno, false);
  assert.equal(m.resposta.ocorreu, true);
  assert.ok(!contatoPertenceVisao(m, "aguardando-retorno-portfolio"));
});

test("portfólio enviado SEM solicitação registrada não é pendência", () => {
  // Envio proativo: nunca inventa uma solicitação que não existe.
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    ev("portfolio_enviado", "2026-07-06"),
  ]);
  assert.equal(m.portfolio.solicitado.ocorreu, false);
  assert.equal(m.portfolio.pendente, false);
  assert.equal(m.portfolio.aguardandoRetorno, true);
});

test("os eventos de portfólio aceitam aliases de leitura", () => {
  for (const [alias, canonico] of [
    ["Portfólio solicitado", "portfolio_solicitado"],
    ["pediu portfolio", "portfolio_solicitado"],
    ["Portfólio enviado", "portfolio_enviado"],
    ["envio de portfolio", "portfolio_enviado"],
    ["Retorno do portfólio recebido", "retorno_portfolio_recebido"],
  ] as const) {
    assert.equal(reconhecerEventoComercial(alias), canonico, `alias "${alias}"`);
  }
});

test("portfólio nunca inventa data nem responsável a partir do status", () => {
  // Nenhum status legado significa portfólio — só evento registrado.
  for (const status of ["1º MENSAGEM ENVIADA", "2º MENSAGEM ENVIADA", "Respondeu", "Em conversa"]) {
    const m = derivarModeloComercial({ status }, []);
    assert.equal(m.portfolio.solicitado.ocorreu, false, `${status} não implica portfólio`);
    assert.equal(m.portfolio.enviado.em, null);
    assert.equal(m.portfolio.enviado.responsavelId, null);
  }
});

// ---------------------------------------------------------------------------
// derivarMarcosJornada — a Jornada nunca pode duplicar o Status ao lado
// (achado real da auditoria de status/jornada legados: telas mostravam
// "Status: Em nutrição" + "Jornada: Conectado + Comunicação enviada",
// "Status: Respondeu" + "Jornada: Conectado + Respondeu", etc. — o mesmo
// fato duas vezes com palavras diferentes).
// ---------------------------------------------------------------------------

for (const status of ["Em agendamento", "Em nutrição", "Respondeu", "Apresentação enviada"]) {
  test(`sem interações registradas, status "${status}" não produz nenhum chip de jornada redundante`, () => {
    const modelo = derivarModeloComercial({ status }, []);
    const marcos = derivarMarcosJornada(modelo, false);
    for (const m of marcos) {
      assert.notEqual(
        m.marco.origem,
        "status",
        `chip "${m.rotulo}" só é inferido do status — duplica o badge de Status`,
      );
    }
  });
}

test('status "Convite enviado" sem interações não produz chip "Convite enviado" (mesma palavra do Status)', () => {
  const modelo = derivarModeloComercial({ status: "Convite enviado" }, []);
  const marcos = derivarMarcosJornada(modelo, false);
  assert.equal(
    marcos.some((m) => m.chave === "convite"),
    false,
  );
});

test('conexão aceita por EVENTO real produz o chip "Conectado" (acrescenta data/responsável que o Status não mostra)', () => {
  const modelo = derivarModeloComercial({ status: "Em nutrição" }, [
    ev("conexao_aceita", "2026-07-01", { responsavel_id: ANA }),
  ]);
  const marcos = derivarMarcosJornada(modelo, false);
  const conectado = marcos.find((m) => m.chave === "conectado");
  assert.ok(conectado, 'chip "Conectado" deveria aparecer quando há evento real por trás');
  assert.equal(conectado?.marco.origem, "evento");
});

test('"Não aceitou" e "Verificações sem aceite" continuam sempre visíveis mesmo sem evento (não são óbvios a partir do Status sozinho)', () => {
  const naoAceitou = derivarModeloComercial({ status: "Não aceitou" }, []);
  assert.deepEqual(
    derivarMarcosJornada(naoAceitou, false).map((m) => m.chave),
    ["nao-aceitou"],
  );

  const semAceite = derivarModeloComercial(
    { status: "Convite enviado", verificacoes_convite: 5 },
    [],
  );
  assert.deepEqual(
    derivarMarcosJornada(semAceite, false).map((m) => m.chave),
    ["sem-aceite"],
  );
});

test("nenhum chip por modelo.situacao — a situação continua disponível no modelo, só não vira chip duplicado", () => {
  for (const status of ["Agendado", "Em proposta", "Ganho", "Perdido"]) {
    const modelo = derivarModeloComercial({ status }, []);
    assert.notEqual(modelo.situacao, "Sem abordagem comercial", `${status} deveria ter situação`);
    const marcos = derivarMarcosJornada(modelo, false);
    assert.equal(
      marcos.some((m) =>
        ["Reunião agendada", "Oportunidade", "Ganho", "Encerrado"].includes(m.rotulo),
      ),
      false,
      `${status} não deveria gerar chip de situação — modelo.situacao já basta`,
    );
  }
});

test("sem nenhum marco e sem abordagem: honesto ('Sem abordagem' só quando é verdade)", () => {
  const modelo = derivarModeloComercial({ status: "Não conectado" }, []);
  assert.equal(modelo.abordado, false);
  assert.deepEqual(derivarMarcosJornada(modelo, false), []);
});

test("sem chips mas COM abordado=true (ex.: status 'Respondeu' sem evento): nunca mostrar 'Sem abordagem' — seria falso", () => {
  const modelo = derivarModeloComercial({ status: "Respondeu" }, []);
  assert.equal(modelo.abordado, true, "'Respondeu' comprova comunicação ativa, mesmo sem evento");
  assert.deepEqual(derivarMarcosJornada(modelo, false), []);
});

test("bug real corrigido (2026-08-27): 'Em nutrição' sem interação registrada e depois 'Perdido' nunca aparece como 'Sem abordagem'", () => {
  // Sem nenhuma `interacao` gravada — só o status atual "Perdido" (o cenário
  // real do bug: nutrição feita sem registrar evento, contato depois perdido).
  const modelo = derivarModeloComercial({ status: "Perdido" }, []);
  assert.equal(
    modelo.abordado,
    true,
    "Perdido sempre implica abordagem prévia (isContatoJaAbordado, situacao.ts) — nunca 'Sem abordagem'",
  );
  assert.deepEqual(derivarMarcosJornada(modelo, false), []);
});

test("abordagem com evento real preservada mesmo depois de 'Perdido'", () => {
  const modelo = derivarModeloComercial({ status: "Perdido" }, [
    ev("abordagem_comercial_enviada", "2026-07-20", { responsavel_id: ANA }),
  ]);
  assert.equal(modelo.abordado, true);
  assert.equal(modelo.abordagem.ocorreu, true);
  assert.equal(modelo.abordagem.origem, "evento");
});

test("bug real corrigido (2026-08-27): 'Perdido'/'Ganho' sem nenhum evento de convite/aceite NUNCA afirmam 'convite_enviado' (relacionamento já encerrado, não dá pra afirmar que ainda aguarda aceite)", () => {
  // "Perdido"/"Ganho" são alcançáveis de QUALQUER etapa, inclusive direto de
  // "Convite enviado" sem nunca ter conectado (STATUS_COM_CONEXAO exclui os
  // dois de propósito) — sem evento real, não há como saber se conectou.
  for (const status of ["Perdido", "Ganho"]) {
    const modelo = derivarModeloComercial({ status }, []);
    assert.notEqual(
      modelo.conexao.estado,
      "convite_enviado",
      `"${status}" sem evento não deveria afirmar convite ainda pendente`,
    );
  }
});

test("conexão aceita por EVENTO real continua 'conectado' mesmo com status atual 'Perdido' (nunca perde evidência real)", () => {
  const modelo = derivarModeloComercial({ status: "Perdido" }, [
    ev("conexao_aceita", "2026-07-01", { responsavel_id: ANA }),
  ]);
  assert.equal(modelo.conexao.estado, "conectado");
  assert.equal(modelo.conexao.aceite.origem, "evento");
});

// --- histórico de transições como evidência (sem virar interação) -----

test("A) histórico real de 'Em nutrição' antes de 'Perdido', sem nenhuma interação — nunca retorna 'Sem abordagem' nem 'nao_convidado'", () => {
  const modelo = derivarModeloComercial(
    { status: "Perdido" },
    [],
    [{ status_novo: "Em nutrição", data_transicao: "2026-07-01T10:00:00Z" }],
  );
  assert.equal(modelo.abordado, true);
  assert.equal(
    modelo.conexao.estado,
    "conectado",
    "histórico prova conexão mesmo sem evento e sem status atual conectado",
  );
  assert.equal(modelo.conexao.aceite.origem, "transicao");
  assert.equal(modelo.conexao.aceite.em, "2026-07-01T10:00:00Z");
});

test("B) status terminal 'Perdido' com histórico de 'Em proposta' anterior — abordagem permanece comprovada via transição, nunca some", () => {
  const modelo = derivarModeloComercial(
    { status: "Perdido" },
    [],
    [
      {
        status_novo: "Em proposta",
        data_transicao: "2026-06-15T09:00:00Z",
        responsavel_id: "resp-x",
      },
    ],
  );
  assert.equal(modelo.abordagem.ocorreu, true);
  assert.equal(modelo.abordagem.origem, "transicao");
  assert.equal(modelo.abordagem.em, "2026-06-15T09:00:00Z");
  assert.equal(modelo.abordagem.responsavelId, "resp-x");
});

test("C) sem histórico e sem interação — nunca inventa apresentação/abordagem/conexão (só 'abordado' pela regra geral de status terminal)", () => {
  const modelo = derivarModeloComercial({ status: "Perdido" }, [], []);
  assert.equal(modelo.apresentacao.ocorreu, false);
  assert.equal(modelo.abordagem.ocorreu, false);
  assert.equal(modelo.conexao.estado, "nao_convidado");
  assert.equal(
    modelo.abordado,
    true,
    "regra pré-existente: 'Perdido' sempre pressupõe trabalho prévio, não depende de invenção de evento",
  );
});

test("D) histórico parcial (só prova conexão) — usa somente o que pode ser provado, nunca infere apresentação/abordagem junto", () => {
  const modelo = derivarModeloComercial(
    { status: "Perdido" },
    [],
    [{ status_novo: "Conectado", data_transicao: "2026-05-01T00:00:00Z" }],
  );
  assert.equal(modelo.conexao.estado, "conectado");
  assert.equal(modelo.apresentacao.ocorreu, false, "histórico só prova conexão, não apresentação");
  assert.equal(
    modelo.abordagem.ocorreu,
    false,
    "histórico só prova conexão, não abordagem comercial",
  );
});

test("histórico de transição: entre múltiplas transições que provam o mesmo fato, usa a mais antiga (data real do primeiro alcance)", () => {
  const modelo = derivarModeloComercial(
    { status: "Perdido" },
    [],
    [
      { status_novo: "Em proposta", data_transicao: "2026-08-01T00:00:00Z" },
      { status_novo: "Em proposta", data_transicao: "2026-06-01T00:00:00Z" },
      { status_novo: "Em nutrição", data_transicao: "2026-07-01T00:00:00Z" },
    ],
  );
  assert.equal(
    modelo.abordagem.em,
    "2026-06-01T00:00:00Z",
    "deve usar a transição mais antiga que prova o fato, não a mais recente",
  );
});

test("evidência real por EVENTO nunca é sobreposta por evidência de histórico (evento tem prioridade)", () => {
  const modelo = derivarModeloComercial(
    { status: "Perdido" },
    [ev("apresentacao_enviada", "2026-08-10")],
    [{ status_novo: "Em nutrição", data_transicao: "2026-01-01T00:00:00Z" }],
  );
  assert.equal(modelo.apresentacao.origem, "evento");
  assert.equal(modelo.apresentacao.em, "2026-08-10");
});

test("status atual já prova o fato — histórico não é sequer consultado (não decai uma prova mais forte para uma mais fraca)", () => {
  const modelo = derivarModeloComercial(
    { status: "Em proposta" },
    [],
    [{ status_novo: "Em nutrição", data_transicao: "2026-01-01T00:00:00Z" }],
  );
  assert.equal(modelo.abordagem.origem, "status");
});

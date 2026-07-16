export const SEGMENTOS = [
  "Mineração","Siderurgia","Fertilizantes","Logística","Infraestrutura",
  "Portos","Ferrovias","Indústria","Energia","Outros",
] as const;

export const COMMODITIES = [
  "Minério de ferro","Ouro","Cobre","Níquel","Lítio","Bauxita","Nióbio",
  "Fosfato","Zinco","Prata","Terras raras","Fertilizantes","Outros",
] as const;

export const STATUS_EMPRESA = [
  "Não iniciada","Em mapeamento","Contatos identificados","Abordagem iniciada",
  "Em relacionamento","Reunião realizada","Oportunidade aberta","Sem fit","Pausada","Cliente",
] as const;

export const PRIORIDADE_EMPRESA = ["Alta","Média","Baixa"] as const;

/**
 * Lista oficial de áreas comerciais (padronizada — não adicionar valores fora
 * desta lista). "Outro" foi adicionado para o classificador automático de
 * área por cargo (ver areaClassifier.ts) — mesmo padrão já usado em
 * SENIORIDADES, que também termina em "Outro" como resultado explícito de
 * "nenhum termo bateu com segurança", em vez de forçar um valor arbitrário.
 */
export const AREAS = [
  "Operações","Planejamento","Engenharia","Projetos","TI/Inovação",
  "Melhoria Contínua/Excelência Operacional","Outro",
] as const;
export type AreaOficial = (typeof AREAS)[number];

/**
 * Lista oficial de senioridade (padronizada — ver classificarSenioridadeContato em
 * classify.ts, que classifica automaticamente contatos sem senioridade preenchida).
 * Substituiu uma lista anterior mais granular; contatos antigos com valores fora
 * desta lista mantêm o texto salvo no banco (não são migrados automaticamente).
 */
export const SENIORIDADES = [
  "C-Level","VP","Diretor","Head","Superintendente","Gerente",
  "Coordenador","Especialista","Analista","Supervisor","Técnico","Outro",
] as const;

export const PRIORIDADE_CONTATO = ["Alta","Média","Baixa","Descartar"] as const;

/**
 * Serviço/Produto de interesse do contato — seleção única, campo opcional
 * (contatos antigos permanecem `null`, nunca um valor inventado). Fonte única
 * usada em cadastro, edição, filtro, CSV, cards e perfil — nunca duplicar este
 * array em outro componente. Ver `contatos.servico_produto` (migration
 * 20260716120000, criada e ainda não aplicada — schemaFlags.ts).
 */
export const SERVICOS_PRODUTOS_CONTATO = ["SIMUL8", "Consultoria"] as const;
export type ServicoProdutoContato = (typeof SERVICOS_PRODUTOS_CONTATO)[number];

/**
 * Régua oficial e única de status de abordagem de Contatos (padronizada — ver
 * normalizarStatusAbordagem em situacao.ts, que converte status antigos/variações
 * do Notion/CSV para esta lista). Não adicionar valores fora desta lista.
 * "Convite enviado" substitui o extinto "Conectado". "1º MENSAGEM ENVIADA" só deve
 * ser usado quando uma mensagem de fato foi enviada — não confundir com convite/
 * conexão do LinkedIn, que é "Convite enviado".
 *
 * "1º MENSAGEM ENVIADA"/"2º MENSAGEM ENVIADA" (renomeados nesta tarefa — antes
 * "Mensagem enviada"/"Segunda mensagem enviada", grafias antigas mantidas só como
 * alias de leitura em normalizarStatusAbordagem, nunca oferecidas como opção nova)
 * completam a cadência oficial de 4 etapas (Convite enviado → 1º MENSAGEM ENVIADA →
 * 2º MENSAGEM ENVIADA → Última verificação — ver src/lib/crm/atividades.ts).
 * `status` é uma coluna TEXT sem CHECK constraint no banco (ver supabase/migrations),
 * então renomear aqui não exige nenhuma migration de schema — só atualização dos
 * dados já salvos (ver Etapa 9 da tarefa de renomeação).
 *
 * "Em conversa" é status OFICIAL próprio (não normalizado para outro — ver
 * situacao.ts). A classificação "em conversa" para o Dashboard e página dedicada
 * é calculada por isContatoEmConversa() (situacao.ts), que combina vários status
 * avançados + vínculo a negócio ativo — não confundir com o status literal
 * "Em conversa", que é só um dos vários estágios possíveis.
 *
 * "Conectado" e "Não aceitou" (adicionados nesta tarefa) ficam entre "Convite
 * enviado" e "1º MENSAGEM ENVIADA": "Conectado" = aceitou a conexão do LinkedIn,
 * ainda sem mensagem enviada; "Não aceitou" = verificado e ainda sem aceite até a
 * data da checagem. Nenhum dos dois é "conversa ativa" (ver situacao.ts). Esta
 * tarefa reintroduz deliberadamente "Conectado" como status oficial — decisão que
 * substitui a nota anterior deste arquivo ("Conectado" e "Conexão aceita" como
 * status descontinuados/normalizados para "Convite enviado"); ver situacao.ts
 * para o ajuste correspondente nos aliases de normalização.
 */
// Reexporta STATUS_ABORDAGEM_OFICIAIS (situacao.ts) — mesmo array, nunca uma
// segunda lista mantida à mão (achado da auditoria "fonte única de status":
// as duas listas já divergiam em espírito, mesmo batendo em valores até
// agora — este reexport torna a divergência estruturalmente impossível).
export { STATUS_ABORDAGEM_OFICIAIS as STATUS_CONTATO } from "./situacao";

/**
 * Canais oficiais de conversa em andamento com o contato (campo canais_conversa,
 * múltipla seleção — ver normalizarCanaisConversa em classify.ts). Distinto de
 * CANAIS/FONTES abaixo, que descrevem canal principal/origem do cadastro.
 */
export const CANAIS_CONVERSA = ["LinkedIn", "WhatsApp", "E-mail"] as const;
export type CanalConversa = (typeof CANAIS_CONVERSA)[number];

export const CANAIS = ["LinkedIn","E-mail","WhatsApp","Telefone","Indicação","Evento","Outro"] as const;
export const FONTES = ["LinkedIn","Pesquisa manual","Base interna","Indicação","Evento","Site da empresa","Outro"] as const;

export const TIPO_INTERACAO = [
  "Mensagem LinkedIn","E-mail","Ligação","Reunião","Follow-up",
  "Envio de apresentação","Demonstração","Proposta","Outro",
] as const;

export const RESULTADO_INTERACAO = [
  "Sem resposta","Respondeu","Pediu material","Pediu reunião",
  "Encaminhou para outra pessoa","Sem interesse","Aguardando retorno","Oportunidade criada",
] as const;

export const TIPO_TAREFA = [
  "Enviar mensagem","Enviar e-mail","Fazer follow-up","Agendar reunião",
  "Enviar apresentação","Preparar proposta","Atualizar CRM","Pesquisar contatos",
] as const;

export const STATUS_TAREFA = ["Aberta","Em andamento","Concluída","Cancelada","Vencida"] as const;

/**
 * Pipeline de Oportunidades — ordem oficial única (Kanban, listas, seletores,
 * filtros, criação, edição, indicadores, Dashboard — nunca duplicar/reordenar
 * em outro lugar). "Lead identificado" e "Abordagem iniciada" foram removidas
 * por pertencerem à prospecção de Contatos, não ao controle de oportunidade em
 * si. "Apresentação realizada" (nome antigo) foi renomeada para "Apresentação
 * inicial enviada" e reposicionada como 1ª etapa — dado antigo com o nome
 * anterior é normalizado na leitura (nunca alterado no banco), ver
 * `normalizarEtapaOportunidade`/`ETAPA_ALIASES` em oportunidades.ts.
 */
export const ETAPAS_FUNIL = [
  "Apresentação inicial enviada","Interesse confirmado","Reunião agendada",
  "Diagnóstico em andamento","Proposta solicitada","Proposta enviada",
  "Negociação","Ganho","Perdido",
] as const;
export type Etapa = (typeof ETAPAS_FUNIL)[number];

export const TIPO_MODELO = [
  "Convite LinkedIn","Segunda mensagem LinkedIn","E-mail de apresentação",
  "Follow-up 1","Follow-up 2","Envio de apresentação",
  "Convite para reunião","Pós-reunião",
] as const;

/** Status de Negócios/Propostas — distintos do status de abordagem de Contatos. */
export const STATUS_NEGOCIO = [
  "Proposta em preparação","Proposta enviada","Em negociação","Aguardando retorno",
  "Reunião de negociação agendada","Ajuste de proposta solicitado","Aprovada",
  "Ganha","Perdida","Pausada",
] as const;

export const TIPO_VENDA = [
  "Licença nova","Renovação","Expansão de licenças","Piloto","Treinamento","Consultoria associada",
] as const;

export const PERIODO_CONTRATADO = ["Mensal","Anual","Outro"] as const;

export const MOEDAS = ["BRL","USD","EUR"] as const;

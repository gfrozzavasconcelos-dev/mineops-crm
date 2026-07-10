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

/** Lista oficial de áreas comerciais (padronizada — não adicionar valores fora desta lista). */
export const AREAS = [
  "Operações","Planejamento","Engenharia","Projetos","TI/Inovação",
  "Melhoria Contínua/Excelência Operacional",
] as const;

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
 * Régua oficial e única de status de abordagem de Contatos (padronizada — ver
 * normalizarStatusAbordagem em situacao.ts, que converte status antigos/variações
 * do Notion/CSV para esta lista). Não adicionar valores fora desta lista.
 * "Convite enviado" substitui o extinto "Conectado". "Mensagem enviada" só deve
 * ser usado quando uma mensagem de fato foi enviada — não confundir com convite/
 * conexão do LinkedIn, que é "Convite enviado".
 *
 * "Segunda mensagem enviada" foi adicionado para completar a cadência oficial de
 * 4 etapas (Convite enviado → Mensagem enviada → Segunda mensagem enviada → Última
 * verificação — ver src/lib/crm/atividades.ts). `status` é uma coluna TEXT sem
 * CHECK constraint no banco (ver supabase/migrations), então adicionar este valor
 * aqui não exige nenhuma migration.
 */
export const STATUS_CONTATO = [
  "Não abordado","Convite enviado","Mensagem enviada","Segunda mensagem enviada","Respondeu","E-mail enviado",
  "Apresentação enviada","Follow-up necessário","Reunião agendada","Reunião realizada",
  "Oportunidade criada","Sem interesse","Sem fit","Perdido","Cliente",
] as const;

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
 * Pipeline de Oportunidades — controla o avanço comercial inicial (até diagnóstico/
 * apresentação). "Lead identificado" e "Abordagem iniciada" foram removidas por
 * pertencerem à prospecção de Contatos, não ao controle de oportunidade em si.
 */
export const ETAPAS_FUNIL = [
  "Interesse confirmado","Reunião agendada","Diagnóstico em andamento",
  "Apresentação realizada","Proposta solicitada","Proposta enviada",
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

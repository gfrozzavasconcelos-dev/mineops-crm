-- Índices adicionais para reduzir lentidão em filtros/joins usados no dia a dia do
-- CRM (Dashboard, Contatos, Tarefas, Oportunidades, Negócios, Empresas). Somente
-- leitura de schema, nenhum dado é alterado. Todos idempotentes (IF NOT EXISTS).
-- Não altera RLS, não altera colunas, não faz drop.

-- contatos: usados no filtro "Todos os canais" (.contains(), operador @>) e na busca
-- por e-mail (campo incluído no OR de busca textual em /contatos).
CREATE INDEX IF NOT EXISTS contatos_canais_conversa_gin_idx ON public.contatos USING gin (canais_conversa);
CREATE INDEX IF NOT EXISTS contatos_email_idx ON public.contatos(email);

-- tarefas: usados nos filtros de /tarefas e nos joins de contato/empresa vinculados.
CREATE INDEX IF NOT EXISTS tarefas_responsavel_id_idx ON public.tarefas(responsavel_id);
CREATE INDEX IF NOT EXISTS tarefas_empresa_id_idx ON public.tarefas(empresa_id);
CREATE INDEX IF NOT EXISTS tarefas_contato_id_idx ON public.tarefas(contato_id);

-- oportunidades: usados no Kanban por responsável e no join de contato principal.
CREATE INDEX IF NOT EXISTS oportunidades_contato_id_idx ON public.oportunidades(contato_id);
CREATE INDEX IF NOT EXISTS oportunidades_responsavel_id_idx ON public.oportunidades(responsavel_id);

-- negocios: usados no filtro por responsável e na ordenação por previsão de fechamento.
CREATE INDEX IF NOT EXISTS negocios_responsavel_id_idx ON public.negocios(responsavel_id);
CREATE INDEX IF NOT EXISTS negocios_data_prevista_fechamento_idx ON public.negocios(data_prevista_fechamento);

-- empresas: usado no filtro por responsável em /empresas.
CREATE INDEX IF NOT EXISTS empresas_responsavel_id_idx ON public.empresas(responsavel_id);

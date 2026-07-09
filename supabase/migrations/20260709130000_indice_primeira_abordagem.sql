-- Índice aditivo para contatos.data_primeira_abordagem — único item da lista de
-- índices pedida nesta tarefa que ainda não tinha migration (ver
-- docs/diagnostico-performance-arquitetura-crm.md, achado #10, e
-- docs/correcoes-performance-arquitetura-crm.md). Todo o resto da lista já
-- estava coberto pelas migrations anteriores (schema base,
-- indices_adicionais, indices_performance, negocios).
-- Idempotente (IF NOT EXISTS), não altera dados, não altera RLS, não faz drop.

CREATE INDEX IF NOT EXISTS contatos_data_primeira_abordagem_idx ON public.contatos(data_primeira_abordagem);

-- Índices adicionais para os campos mais usados em filtros/ordenação server-side
-- que ainda não tinham índice dedicado (ver docs/supabase-schema-inferido.md,
-- seções 7 e 8). Todos idempotentes (IF NOT EXISTS) — seguros de reaplicar.

CREATE INDEX IF NOT EXISTS contatos_empresa_id_idx ON public.contatos(empresa_id);
CREATE INDEX IF NOT EXISTS contatos_area_idx ON public.contatos(area);
CREATE INDEX IF NOT EXISTS contatos_senioridade_idx ON public.contatos(senioridade);
CREATE INDEX IF NOT EXISTS contatos_responsavel_id_idx ON public.contatos(responsavel_id);
CREATE INDEX IF NOT EXISTS contatos_nome_idx ON public.contatos(nome);

CREATE INDEX IF NOT EXISTS empresas_nome_idx ON public.empresas(nome);

CREATE INDEX IF NOT EXISTS oportunidades_empresa_id_idx ON public.oportunidades(empresa_id);

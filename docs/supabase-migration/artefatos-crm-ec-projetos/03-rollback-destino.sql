-- =====================================================================
-- ROLLBACK — remove TUDO que 01-schema-completo.sql criou no destino
-- (biwzcyeziuggvnsvyyks). Só rodar se o destino ainda não tiver dados
-- importados que você queira manter (ex.: schema aplicado com erro,
-- quer recomeçar do zero). NÃO afeta a origem (fhsjmfpivwlvamuiwqqd) —
-- este script nunca se conecta a ela.
--
-- Ordem inversa das dependências de FK (filhas antes das pais).
-- =====================================================================

drop table if exists public.negocios_contatos cascade;
drop table if exists public.negocios cascade;
drop table if exists public.oportunidades cascade;
drop table if exists public.tarefas cascade;
drop table if exists public.interacoes cascade;
drop table if exists public.contatos cascade;
drop table if exists public.empresas cascade;
drop table if exists public.config_listas cascade;
drop table if exists public.modelos_mensagem cascade;
drop table if exists public.responsaveis cascade;

drop function if exists public.update_updated_at_column() cascade;

-- Depois de rodar isto, confirme com 02-validacao-pos-schema.sql que
-- todas as 10 tabelas voltaram a aparecer como "NAO" em "01. tabela existe
-- em public?" antes de tentar aplicar 01-schema-completo.sql de novo.

# Checklist pré-migração

> Marcar cada item antes de iniciar qualquer execução real (backup, restore,
> troca de variáveis). Ver `MIGRACAO_SUPABASE.md` para o contexto completo de
> cada item.

- [ ] **Confirmar origem real** — usuário verificou no painel do Lovable qual
      Supabase está de fato conectado ao Preview/Publish hoje, comparando com
      os 2 project refs mapeados em `MIGRACAO_SUPABASE.md` Seção 2.1 (sem
      copiar chave para fora do painel do Lovable).
- [ ] **Confirmar destino Pro** — project ref do novo projeto Supabase da
      empresa informado e anotado (fora deste repositório, se for sensível).
- [ ] **Confirmar acesso administrativo** — usuário confirma que tem
      permissão de Owner/Admin no projeto destino (necessário para aplicar
      migrations e configurar RLS).
- [ ] **Confirmar project ref origem** — mesmo ref usado no passo "Confirmar
      origem real" acima, documentado (sem chave) para referência durante a
      execução.
- [ ] **Confirmar project ref destino** — mesmo ref do passo "Confirmar
      destino Pro", documentado (sem chave).
- [ ] **Confirmar que o CRM em produção está parado ou que há janela
      definida** — decidir e comunicar ao time comercial uma janela de baixo
      uso para o corte, ou aceitar o risco de uma escrita perdida durante a
      troca (não recomendado sem janela).
- [ ] **Confirmar backup** — plano de backup revisado e testável (ver
      `comandos-sugeridos.md` e `MIGRACAO_SUPABASE.md` Seção 11).
- [ ] **Confirmar restore** — plano de restauração revisado (ver
      `MIGRACAO_SUPABASE.md` Seção 12), incluindo a correção já conhecida da
      coluna gerada `empresas.nome_normalizado`.
- [ ] **Confirmar validação local** — ambiente local (`.env.local`) pronto
      para apontar temporariamente para o destino de teste, sem tocar no
      `.env` de produção.
- [ ] **Confirmar extensão Chrome** — inventário das 4 dependências
      hardcoded (`manifest.json`, `background.js`, `options.js`,
      `options.html`) revisado, pronto para atualizar depois do corte.
- [ ] **Confirmar rollback** — plano de rollback (`plano-rollback.md`) lido e
      entendido por quem vai executar a migração, com o Supabase antigo
      garantidamente intacto e acessível durante toda a janela.

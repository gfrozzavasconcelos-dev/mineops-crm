export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      config_listas: {
        Row: {
          created_at: string;
          id: string;
          ordem: number | null;
          tipo: string;
          valor: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          ordem?: number | null;
          tipo: string;
          valor: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          ordem?: number | null;
          tipo?: string;
          valor?: string;
        };
        Relationships: [];
      };
      contatos: {
        Row: {
          area: string | null;
          canais_conversa: string[];
          canal_principal: string | null;
          cargo: string;
          created_at: string;
          data_primeira_abordagem: string | null;
          data_ultima_interacao: string | null;
          email: string | null;
          empresa_id: string | null;
          fonte: string | null;
          id: string;
          idioma: string | null;
          linkedin: string | null;
          linkedin_chave: string | null;
          linkedin_normalizado: string | null;
          motivo_perda: string | null;
          nome: string;
          nome_normalizado: string | null;
          observacoes: string | null;
          pais: string | null;
          perda_motivos: string[];
          prioridade: string;
          proximo_followup: string | null;
          responsavel_id: string | null;
          senioridade: string | null;
          servicos_produtos: string[];
          status: string;
          tags: string[] | null;
          telefone: string | null;
          updated_at: string;
          verificacao_convite_em: string | null;
          verificacoes_convite: number;
        };
        Insert: {
          area?: string | null;
          canais_conversa?: string[];
          canal_principal?: string | null;
          cargo: string;
          created_at?: string;
          data_primeira_abordagem?: string | null;
          data_ultima_interacao?: string | null;
          email?: string | null;
          empresa_id?: string | null;
          fonte?: string | null;
          id?: string;
          idioma?: string | null;
          linkedin?: string | null;
          linkedin_chave?: string | null;
          linkedin_normalizado?: string | null;
          motivo_perda?: string | null;
          nome: string;
          nome_normalizado?: string | null;
          observacoes?: string | null;
          pais?: string | null;
          perda_motivos?: string[];
          prioridade?: string;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          senioridade?: string | null;
          servicos_produtos?: string[];
          status?: string;
          tags?: string[] | null;
          telefone?: string | null;
          updated_at?: string;
          verificacao_convite_em?: string | null;
          verificacoes_convite?: number;
        };
        Update: {
          area?: string | null;
          canais_conversa?: string[];
          canal_principal?: string | null;
          cargo?: string;
          created_at?: string;
          data_primeira_abordagem?: string | null;
          data_ultima_interacao?: string | null;
          email?: string | null;
          empresa_id?: string | null;
          fonte?: string | null;
          id?: string;
          idioma?: string | null;
          linkedin?: string | null;
          linkedin_chave?: string | null;
          linkedin_normalizado?: string | null;
          motivo_perda?: string | null;
          nome?: string;
          nome_normalizado?: string | null;
          observacoes?: string | null;
          pais?: string | null;
          perda_motivos?: string[];
          prioridade?: string;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          senioridade?: string | null;
          servicos_produtos?: string[];
          status?: string;
          tags?: string[] | null;
          telefone?: string | null;
          updated_at?: string;
          verificacao_convite_em?: string | null;
          verificacoes_convite?: number;
        };
        Relationships: [
          {
            foreignKeyName: "contatos_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contatos_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      empresas: {
        Row: {
          created_at: string;
          estado: string | null;
          id: string;
          linkedin: string | null;
          mapeada: boolean;
          nome: string;
          nome_normalizado: string | null;
          observacoes: string | null;
          pais: string | null;
          porte: string | null;
          prioridade: string;
          responsavel_id: string | null;
          segmento: string | null;
          status: string;
          tipo_operacao: string | null;
          updated_at: string;
          website: string | null;
        };
        Insert: {
          created_at?: string;
          estado?: string | null;
          id?: string;
          linkedin?: string | null;
          mapeada?: boolean;
          nome: string;
          nome_normalizado?: string | null;
          observacoes?: string | null;
          pais?: string | null;
          porte?: string | null;
          prioridade?: string;
          responsavel_id?: string | null;
          segmento?: string | null;
          status?: string;
          tipo_operacao?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          created_at?: string;
          estado?: string | null;
          id?: string;
          linkedin?: string | null;
          mapeada?: boolean;
          nome?: string;
          nome_normalizado?: string | null;
          observacoes?: string | null;
          pais?: string | null;
          porte?: string | null;
          prioridade?: string;
          responsavel_id?: string | null;
          segmento?: string | null;
          status?: string;
          tipo_operacao?: string | null;
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "empresas_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      historico_transicoes_negocio: {
        Row: {
          created_at: string;
          data_transicao: string;
          empresa_id: string | null;
          id: string;
          motivo_perda: string | null;
          negocio_id: string;
          observacao: string | null;
          origem_alteracao: string;
          perda_motivos: string[] | null;
          responsavel_id: string | null;
          status_anterior: string | null;
          status_novo: string;
        };
        Insert: {
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          id?: string;
          motivo_perda?: string | null;
          negocio_id: string;
          observacao?: string | null;
          origem_alteracao?: string;
          perda_motivos?: string[] | null;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo: string;
        };
        Update: {
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          id?: string;
          motivo_perda?: string | null;
          negocio_id?: string;
          observacao?: string | null;
          origem_alteracao?: string;
          perda_motivos?: string[] | null;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo?: string;
        };
        Relationships: [
          {
            foreignKeyName: "historico_transicoes_negocio_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_negocio_negocio_id_fkey";
            columns: ["negocio_id"];
            isOneToOne: false;
            referencedRelation: "negocios";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_negocio_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      historico_transicoes_oportunidade: {
        Row: {
          contato_id: string | null;
          created_at: string;
          data_transicao: string;
          empresa_id: string | null;
          etapa_anterior: string | null;
          etapa_nova: string;
          id: string;
          motivo_perda: string | null;
          observacao: string | null;
          oportunidade_id: string;
          origem_alteracao: string;
          perda_motivos: string[] | null;
          responsavel_id: string | null;
        };
        Insert: {
          contato_id?: string | null;
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          etapa_anterior?: string | null;
          etapa_nova: string;
          id?: string;
          motivo_perda?: string | null;
          observacao?: string | null;
          oportunidade_id: string;
          origem_alteracao?: string;
          perda_motivos?: string[] | null;
          responsavel_id?: string | null;
        };
        Update: {
          contato_id?: string | null;
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          etapa_anterior?: string | null;
          etapa_nova?: string;
          id?: string;
          motivo_perda?: string | null;
          observacao?: string | null;
          oportunidade_id?: string;
          origem_alteracao?: string;
          perda_motivos?: string[] | null;
          responsavel_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "historico_transicoes_oportunidade_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_oportunidade_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_oportunidade_oportunidade_id_fkey";
            columns: ["oportunidade_id"];
            isOneToOne: false;
            referencedRelation: "oportunidades";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_oportunidade_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      historico_transicoes_status: {
        Row: {
          anula_transicao_id: string | null;
          contato_id: string;
          created_at: string;
          data_transicao: string;
          empresa_id: string | null;
          id: string;
          observacao: string | null;
          origem_alteracao: string;
          responsavel_id: string | null;
          status_anterior: string | null;
          status_novo: string;
        };
        Insert: {
          anula_transicao_id?: string | null;
          contato_id: string;
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          id?: string;
          observacao?: string | null;
          origem_alteracao?: string;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo: string;
        };
        Update: {
          anula_transicao_id?: string | null;
          contato_id?: string;
          created_at?: string;
          data_transicao?: string;
          empresa_id?: string | null;
          id?: string;
          observacao?: string | null;
          origem_alteracao?: string;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo?: string;
        };
        Relationships: [
          {
            foreignKeyName: "historico_transicoes_status_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_status_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_status_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      historico_transicoes_tarefa: {
        Row: {
          created_at: string;
          data_vencimento_anterior: string | null;
          data_vencimento_nova: string | null;
          empresa_id: string | null;
          id: string;
          observacao: string | null;
          origem_alteracao: string;
          responsavel_id: string | null;
          status_anterior: string | null;
          status_novo: string | null;
          tarefa_id: string;
        };
        Insert: {
          created_at?: string;
          data_vencimento_anterior?: string | null;
          data_vencimento_nova?: string | null;
          empresa_id?: string | null;
          id?: string;
          observacao?: string | null;
          origem_alteracao?: string;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo?: string | null;
          tarefa_id: string;
        };
        Update: {
          created_at?: string;
          data_vencimento_anterior?: string | null;
          data_vencimento_nova?: string | null;
          empresa_id?: string | null;
          id?: string;
          observacao?: string | null;
          origem_alteracao?: string;
          responsavel_id?: string | null;
          status_anterior?: string | null;
          status_novo?: string | null;
          tarefa_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "historico_transicoes_tarefa_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_tarefa_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "historico_transicoes_tarefa_tarefa_id_fkey";
            columns: ["tarefa_id"];
            isOneToOne: false;
            referencedRelation: "tarefas";
            referencedColumns: ["id"];
          },
        ];
      };
      interacoes: {
        Row: {
          canal: string | null;
          contato_id: string | null;
          created_at: string;
          data: string;
          empresa_id: string | null;
          id: string;
          idempotency_key: string | null;
          origem: string;
          prazo_anterior: string | null;
          proxima_acao: string | null;
          proximo_followup: string | null;
          responsavel_id: string | null;
          resultado: string | null;
          resumo: string | null;
          tipo: string | null;
          updated_at: string;
        };
        Insert: {
          canal?: string | null;
          contato_id?: string | null;
          created_at?: string;
          data?: string;
          empresa_id?: string | null;
          id?: string;
          idempotency_key?: string | null;
          origem?: string;
          prazo_anterior?: string | null;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          resultado?: string | null;
          resumo?: string | null;
          tipo?: string | null;
          updated_at?: string;
        };
        Update: {
          canal?: string | null;
          contato_id?: string | null;
          created_at?: string;
          data?: string;
          empresa_id?: string | null;
          id?: string;
          idempotency_key?: string | null;
          origem?: string;
          prazo_anterior?: string | null;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          resultado?: string | null;
          resumo?: string | null;
          tipo?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "interacoes_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interacoes_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "interacoes_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      modelos_mensagem: {
        Row: {
          canal: string | null;
          created_at: string;
          id: string;
          idioma: string | null;
          nome: string;
          texto: string;
          tipo: string | null;
          updated_at: string;
          variaveis: string[] | null;
        };
        Insert: {
          canal?: string | null;
          created_at?: string;
          id?: string;
          idioma?: string | null;
          nome: string;
          texto: string;
          tipo?: string | null;
          updated_at?: string;
          variaveis?: string[] | null;
        };
        Update: {
          canal?: string | null;
          created_at?: string;
          id?: string;
          idioma?: string | null;
          nome?: string;
          texto?: string;
          tipo?: string | null;
          updated_at?: string;
          variaveis?: string[] | null;
        };
        Relationships: [];
      };
      negocios: {
        Row: {
          created_at: string;
          data_envio_proposta: string | null;
          data_prevista_fechamento: string | null;
          duracao_meses: number | null;
          empresa_id: string | null;
          id: string;
          inclui_consultoria: boolean;
          inclui_suporte: boolean;
          inclui_treinamento: boolean;
          link_proposta: string | null;
          moeda: string;
          motivo_perda: string | null;
          nome: string;
          observacoes: string | null;
          perda_motivos: string[];
          periodo_contratado: string | null;
          prioridade: string;
          probabilidade: number | null;
          produto: string;
          proxima_acao: string | null;
          proximo_followup: string | null;
          quantidade_licencas: number | null;
          responsavel_id: string | null;
          status: string;
          tipo_licenca: string | null;
          tipo_venda: string | null;
          updated_at: string;
          valor_licenca: number | null;
          valor_total: number | null;
        };
        Insert: {
          created_at?: string;
          data_envio_proposta?: string | null;
          data_prevista_fechamento?: string | null;
          duracao_meses?: number | null;
          empresa_id?: string | null;
          id?: string;
          inclui_consultoria?: boolean;
          inclui_suporte?: boolean;
          inclui_treinamento?: boolean;
          link_proposta?: string | null;
          moeda?: string;
          motivo_perda?: string | null;
          nome: string;
          observacoes?: string | null;
          perda_motivos?: string[];
          periodo_contratado?: string | null;
          prioridade?: string;
          probabilidade?: number | null;
          produto?: string;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          quantidade_licencas?: number | null;
          responsavel_id?: string | null;
          status?: string;
          tipo_licenca?: string | null;
          tipo_venda?: string | null;
          updated_at?: string;
          valor_licenca?: number | null;
          valor_total?: number | null;
        };
        Update: {
          created_at?: string;
          data_envio_proposta?: string | null;
          data_prevista_fechamento?: string | null;
          duracao_meses?: number | null;
          empresa_id?: string | null;
          id?: string;
          inclui_consultoria?: boolean;
          inclui_suporte?: boolean;
          inclui_treinamento?: boolean;
          link_proposta?: string | null;
          moeda?: string;
          motivo_perda?: string | null;
          nome?: string;
          observacoes?: string | null;
          perda_motivos?: string[];
          periodo_contratado?: string | null;
          prioridade?: string;
          probabilidade?: number | null;
          produto?: string;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          quantidade_licencas?: number | null;
          responsavel_id?: string | null;
          status?: string;
          tipo_licenca?: string | null;
          tipo_venda?: string | null;
          updated_at?: string;
          valor_licenca?: number | null;
          valor_total?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "negocios_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "negocios_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      negocios_contatos: {
        Row: {
          contato_id: string;
          created_at: string;
          id: string;
          negocio_id: string;
        };
        Insert: {
          contato_id: string;
          created_at?: string;
          id?: string;
          negocio_id: string;
        };
        Update: {
          contato_id?: string;
          created_at?: string;
          id?: string;
          negocio_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "negocios_contatos_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "negocios_contatos_negocio_id_fkey";
            columns: ["negocio_id"];
            isOneToOne: false;
            referencedRelation: "negocios";
            referencedColumns: ["id"];
          },
        ];
      };
      oportunidades: {
        Row: {
          contato_id: string | null;
          created_at: string;
          data_abertura: string;
          data_prevista_fechamento: string | null;
          empresa_id: string | null;
          etapa: string;
          id: string;
          motivo_perda: string | null;
          nome: string;
          observacoes: string | null;
          perda_motivos: string[];
          prioridade: string;
          probabilidade: number | null;
          proxima_acao: string | null;
          proximo_followup: string | null;
          responsavel_id: string | null;
          updated_at: string;
          valor_estimado: number | null;
        };
        Insert: {
          contato_id?: string | null;
          created_at?: string;
          data_abertura?: string;
          data_prevista_fechamento?: string | null;
          empresa_id?: string | null;
          etapa?: string;
          id?: string;
          motivo_perda?: string | null;
          nome: string;
          observacoes?: string | null;
          perda_motivos?: string[];
          prioridade?: string;
          probabilidade?: number | null;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          updated_at?: string;
          valor_estimado?: number | null;
        };
        Update: {
          contato_id?: string | null;
          created_at?: string;
          data_abertura?: string;
          data_prevista_fechamento?: string | null;
          empresa_id?: string | null;
          etapa?: string;
          id?: string;
          motivo_perda?: string | null;
          nome?: string;
          observacoes?: string | null;
          perda_motivos?: string[];
          prioridade?: string;
          probabilidade?: number | null;
          proxima_acao?: string | null;
          proximo_followup?: string | null;
          responsavel_id?: string | null;
          updated_at?: string;
          valor_estimado?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "oportunidades_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "oportunidades_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "oportunidades_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      proxima_acao_empresa: {
        Row: {
          atualizado_por: string | null;
          contato_id: string | null;
          created_at: string;
          criado_por: string | null;
          data_prevista: string | null;
          descricao: string;
          empresa_id: string;
          hora: string | null;
          id: string;
          observacoes: string | null;
          origem: string;
          prioridade: string;
          proximo_contato_sugerido_id: string | null;
          responsavel_id: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          atualizado_por?: string | null;
          contato_id?: string | null;
          created_at?: string;
          criado_por?: string | null;
          data_prevista?: string | null;
          descricao: string;
          empresa_id: string;
          hora?: string | null;
          id?: string;
          observacoes?: string | null;
          origem?: string;
          prioridade?: string;
          proximo_contato_sugerido_id?: string | null;
          responsavel_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          atualizado_por?: string | null;
          contato_id?: string | null;
          created_at?: string;
          criado_por?: string | null;
          data_prevista?: string | null;
          descricao?: string;
          empresa_id?: string;
          hora?: string | null;
          id?: string;
          observacoes?: string | null;
          origem?: string;
          prioridade?: string;
          proximo_contato_sugerido_id?: string | null;
          responsavel_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "proxima_acao_empresa_atualizado_por_fkey";
            columns: ["atualizado_por"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxima_acao_empresa_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxima_acao_empresa_criado_por_fkey";
            columns: ["criado_por"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxima_acao_empresa_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxima_acao_empresa_proximo_contato_sugerido_id_fkey";
            columns: ["proximo_contato_sugerido_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "proxima_acao_empresa_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
      responsaveis: {
        Row: {
          ativo: boolean;
          created_at: string;
          email: string | null;
          id: string;
          nome: string;
          updated_at: string;
        };
        Insert: {
          ativo?: boolean;
          created_at?: string;
          email?: string | null;
          id?: string;
          nome: string;
          updated_at?: string;
        };
        Update: {
          ativo?: boolean;
          created_at?: string;
          email?: string | null;
          id?: string;
          nome?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tarefa_contatos: {
        Row: {
          contato_id: string;
          created_at: string;
          id: string;
          tarefa_id: string;
        };
        Insert: {
          contato_id: string;
          created_at?: string;
          id?: string;
          tarefa_id: string;
        };
        Update: {
          contato_id?: string;
          created_at?: string;
          id?: string;
          tarefa_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tarefa_contatos_contato_id_fkey";
            columns: ["contato_id"];
            isOneToOne: false;
            referencedRelation: "contatos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tarefa_contatos_tarefa_id_fkey";
            columns: ["tarefa_id"];
            isOneToOne: false;
            referencedRelation: "tarefas";
            referencedColumns: ["id"];
          },
        ];
      };
      tarefas: {
        Row: {
          concluida_em: string | null;
          created_at: string;
          data_vencimento: string | null;
          empresa_id: string | null;
          id: string;
          observacoes: string | null;
          prioridade: string;
          responsavel_id: string | null;
          status: string;
          tipo: string | null;
          titulo: string;
          updated_at: string;
        };
        Insert: {
          concluida_em?: string | null;
          created_at?: string;
          data_vencimento?: string | null;
          empresa_id?: string | null;
          id?: string;
          observacoes?: string | null;
          prioridade?: string;
          responsavel_id?: string | null;
          status?: string;
          tipo?: string | null;
          titulo: string;
          updated_at?: string;
        };
        Update: {
          concluida_em?: string | null;
          created_at?: string;
          data_vencimento?: string | null;
          empresa_id?: string | null;
          id?: string;
          observacoes?: string | null;
          prioridade?: string;
          responsavel_id?: string | null;
          status?: string;
          tipo?: string | null;
          titulo?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tarefas_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tarefas_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "responsaveis";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      crm_reagendar_followup_contato: {
        Args: {
          p_contato_id: string;
          p_empresa_id?: string;
          p_idempotency_key?: string;
          p_novo_prazo: string;
          p_origem?: string;
          p_prazo_anterior: string;
          p_responsavel_id?: string;
        };
        Returns: Json;
      };
      crm_registrar_verificacao_aceite_contato: {
        Args: {
          p_atualizar_proximo_followup: boolean;
          p_contagem_atual: number;
          p_contato_id: string;
          p_empresa_id?: string;
          p_idempotency_key?: string;
          p_nova_contagem: number;
          p_novo_proximo_followup: string;
          p_origem?: string;
          p_prazo_anterior?: string;
          p_responsavel_id?: string;
          p_resultado: string;
          p_verificacao_convite_em: string;
        };
        Returns: Json;
      };
      crm_transicao_etapa_oportunidade: {
        Args: {
          p_atualizar_perda?: boolean;
          p_contato_id?: string;
          p_empresa_id?: string;
          p_etapa_anterior: string;
          p_etapa_nova: string;
          p_motivo_perda?: string;
          p_observacao?: string;
          p_oportunidade_id: string;
          p_origem_alteracao?: string;
          p_perda_motivos?: string[];
          p_responsavel_id?: string;
        };
        Returns: Json;
      };
      crm_marcar_transicao_como_corretiva: {
        Args: {
          p_contato_id: string;
          p_transicao_corretiva_id: string;
          p_transicao_corrigida_id: string;
        };
        Returns: Json;
      };
      crm_transicao_status_contato: {
        Args: {
          p_anula_transicao_id?: string;
          p_contato_id: string;
          p_empresa_id?: string;
          p_observacao?: string;
          p_origem_alteracao?: string;
          p_patch: Json;
          p_responsavel_id?: string;
          p_status_anterior?: string;
          p_status_novo?: string;
        };
        Returns: Json;
      };
      crm_transicao_status_negocio: {
        Args: {
          p_atualizar_perda?: boolean;
          p_empresa_id?: string;
          p_motivo_perda?: string;
          p_negocio_id: string;
          p_observacao?: string;
          p_origem_alteracao?: string;
          p_perda_motivos?: string[];
          p_responsavel_id?: string;
          p_status_anterior: string;
          p_status_novo: string;
        };
        Returns: Json;
      };
      crm_transicao_tarefa: {
        Args: {
          p_data_vencimento_anterior?: string;
          p_data_vencimento_nova?: string;
          p_empresa_id?: string;
          p_observacao?: string;
          p_origem_alteracao?: string;
          p_patch: Json;
          p_responsavel_id?: string;
          p_status_anterior?: string;
          p_status_novo?: string;
          p_tarefa_id: string;
        };
        Returns: Json;
      };
      dashboard_kpis_agregados: {
        Args: {
          p_etapas_oportunidade_atividade: string[];
          p_etapas_oportunidade_fechadas: string[];
          p_fonte_prm: string;
          p_hoje: string;
          p_max_verificacoes_por_status: Json;
          p_status_conectado_ou_abordado: string[];
          p_status_contato_com_atividade: string[];
          p_status_contato_nao_encerrado: string[];
          p_status_em_agendamento: string[];
          p_status_empresa_nao_encerrado: string[];
          p_status_ja_abordado: string[];
          p_status_mensagem_ou_alem: string[];
          p_status_negocio_abertos: string[];
          p_status_negocio_atividade: string[];
          p_status_tarefa_com_atividade: string[];
          p_status_tarefa_nao_encerrado: string[];
          p_vencido_ate: string;
        };
        Returns: Json;
      };
      dashboard_valores_distintos: { Args: never; Returns: Json };
      immutable_unaccent: { Args: { "": string }; Returns: string };
      leads_contagem_por_status_prioridade: {
        Args: {
          p_areas: string[];
          p_busca_pattern: string | null;
          p_empresa_ids: string[];
          p_empresa_ids_busca: string[];
          p_responsavel_ids: string[];
          p_senioridades: string[];
          p_status_list: string[];
        };
        Returns: Json;
      };
      show_limit: { Args: never; Returns: number };
      show_trgm: { Args: { "": string }; Returns: string[] };
      unaccent: { Args: { "": string }; Returns: string };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;

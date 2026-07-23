export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      config_listas: {
        Row: {
          created_at: string
          id: string
          ordem: number | null
          tipo: string
          valor: string
        }
        Insert: {
          created_at?: string
          id?: string
          ordem?: number | null
          tipo: string
          valor: string
        }
        Update: {
          created_at?: string
          id?: string
          ordem?: number | null
          tipo?: string
          valor?: string
        }
        Relationships: []
      }
      contatos: {
        Row: {
          area: string | null
          canais_conversa: string[]
          canal_principal: string | null
          cargo: string
          created_at: string
          data_primeira_abordagem: string | null
          data_ultima_interacao: string | null
          email: string | null
          empresa_id: string | null
          fonte: string | null
          id: string
          idioma: string | null
          linkedin: string | null
          linkedin_chave: string | null
          linkedin_normalizado: string | null
          motivo_perda: string | null
          nome: string
          nome_normalizado: string | null
          observacoes: string | null
          pais: string | null
          perda_motivos: string[]
          prioridade: string
          proximo_followup: string | null
          responsavel_id: string | null
          senioridade: string | null
          servicos_produtos: string[]
          status: string
          tags: string[] | null
          telefone: string | null
          updated_at: string
          verificacao_convite_em: string | null
          verificacoes_convite: number
        }
        Insert: {
          area?: string | null
          canais_conversa?: string[]
          canal_principal?: string | null
          cargo: string
          created_at?: string
          data_primeira_abordagem?: string | null
          data_ultima_interacao?: string | null
          email?: string | null
          empresa_id?: string | null
          fonte?: string | null
          id?: string
          idioma?: string | null
          linkedin?: string | null
          linkedin_chave?: string | null
          linkedin_normalizado?: string | null
          motivo_perda?: string | null
          nome: string
          nome_normalizado?: string | null
          observacoes?: string | null
          pais?: string | null
          perda_motivos?: string[]
          prioridade?: string
          proximo_followup?: string | null
          responsavel_id?: string | null
          senioridade?: string | null
          servicos_produtos?: string[]
          status?: string
          tags?: string[] | null
          telefone?: string | null
          updated_at?: string
          verificacao_convite_em?: string | null
          verificacoes_convite?: number
        }
        Update: {
          area?: string | null
          canais_conversa?: string[]
          canal_principal?: string | null
          cargo?: string
          created_at?: string
          data_primeira_abordagem?: string | null
          data_ultima_interacao?: string | null
          email?: string | null
          empresa_id?: string | null
          fonte?: string | null
          id?: string
          idioma?: string | null
          linkedin?: string | null
          linkedin_chave?: string | null
          linkedin_normalizado?: string | null
          motivo_perda?: string | null
          nome?: string
          nome_normalizado?: string | null
          observacoes?: string | null
          pais?: string | null
          perda_motivos?: string[]
          prioridade?: string
          proximo_followup?: string | null
          responsavel_id?: string | null
          senioridade?: string | null
          servicos_produtos?: string[]
          status?: string
          tags?: string[] | null
          telefone?: string | null
          updated_at?: string
          verificacao_convite_em?: string | null
          verificacoes_convite?: number
        }
        Relationships: [
          {
            foreignKeyName: "contatos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contatos_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      empresas: {
        Row: {
          created_at: string
          estado: string | null
          id: string
          linkedin: string | null
          mapeada: boolean
          nome: string
          nome_normalizado: string | null
          observacoes: string | null
          pais: string | null
          porte: string | null
          prioridade: string
          responsavel_id: string | null
          segmento: string | null
          status: string
          tipo_operacao: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          created_at?: string
          estado?: string | null
          id?: string
          linkedin?: string | null
          mapeada?: boolean
          nome: string
          nome_normalizado?: string | null
          observacoes?: string | null
          pais?: string | null
          porte?: string | null
          prioridade?: string
          responsavel_id?: string | null
          segmento?: string | null
          status?: string
          tipo_operacao?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          created_at?: string
          estado?: string | null
          id?: string
          linkedin?: string | null
          mapeada?: boolean
          nome?: string
          nome_normalizado?: string | null
          observacoes?: string | null
          pais?: string | null
          porte?: string | null
          prioridade?: string
          responsavel_id?: string | null
          segmento?: string | null
          status?: string
          tipo_operacao?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresas_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      historico_transicoes_status: {
        Row: {
          contato_id: string
          created_at: string
          data_transicao: string
          empresa_id: string | null
          id: string
          observacao: string | null
          origem_alteracao: string
          responsavel_id: string | null
          status_anterior: string | null
          status_novo: string
        }
        Insert: {
          contato_id: string
          created_at?: string
          data_transicao?: string
          empresa_id?: string | null
          id?: string
          observacao?: string | null
          origem_alteracao?: string
          responsavel_id?: string | null
          status_anterior?: string | null
          status_novo: string
        }
        Update: {
          contato_id?: string
          created_at?: string
          data_transicao?: string
          empresa_id?: string | null
          id?: string
          observacao?: string | null
          origem_alteracao?: string
          responsavel_id?: string | null
          status_anterior?: string | null
          status_novo?: string
        }
        Relationships: [
          {
            foreignKeyName: "historico_transicoes_status_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historico_transicoes_status_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historico_transicoes_status_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      interacoes: {
        Row: {
          canal: string | null
          contato_id: string | null
          created_at: string
          data: string
          empresa_id: string | null
          id: string
          proxima_acao: string | null
          proximo_followup: string | null
          responsavel_id: string | null
          resultado: string | null
          resumo: string | null
          tipo: string | null
          updated_at: string
        }
        Insert: {
          canal?: string | null
          contato_id?: string | null
          created_at?: string
          data?: string
          empresa_id?: string | null
          id?: string
          proxima_acao?: string | null
          proximo_followup?: string | null
          responsavel_id?: string | null
          resultado?: string | null
          resumo?: string | null
          tipo?: string | null
          updated_at?: string
        }
        Update: {
          canal?: string | null
          contato_id?: string | null
          created_at?: string
          data?: string
          empresa_id?: string | null
          id?: string
          proxima_acao?: string | null
          proximo_followup?: string | null
          responsavel_id?: string | null
          resultado?: string | null
          resumo?: string | null
          tipo?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "interacoes_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interacoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interacoes_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      modelos_mensagem: {
        Row: {
          canal: string | null
          created_at: string
          id: string
          idioma: string | null
          nome: string
          texto: string
          tipo: string | null
          updated_at: string
          variaveis: string[] | null
        }
        Insert: {
          canal?: string | null
          created_at?: string
          id?: string
          idioma?: string | null
          nome: string
          texto: string
          tipo?: string | null
          updated_at?: string
          variaveis?: string[] | null
        }
        Update: {
          canal?: string | null
          created_at?: string
          id?: string
          idioma?: string | null
          nome?: string
          texto?: string
          tipo?: string | null
          updated_at?: string
          variaveis?: string[] | null
        }
        Relationships: []
      }
      negocios: {
        Row: {
          created_at: string
          data_envio_proposta: string | null
          data_prevista_fechamento: string | null
          duracao_meses: number | null
          empresa_id: string | null
          id: string
          inclui_consultoria: boolean
          inclui_suporte: boolean
          inclui_treinamento: boolean
          link_proposta: string | null
          moeda: string
          motivo_perda: string | null
          nome: string
          observacoes: string | null
          perda_motivos: string[]
          periodo_contratado: string | null
          prioridade: string
          probabilidade: number | null
          produto: string
          proxima_acao: string | null
          proximo_followup: string | null
          quantidade_licencas: number | null
          responsavel_id: string | null
          status: string
          tipo_licenca: string | null
          tipo_venda: string | null
          updated_at: string
          valor_licenca: number | null
          valor_total: number | null
        }
        Insert: {
          created_at?: string
          data_envio_proposta?: string | null
          data_prevista_fechamento?: string | null
          duracao_meses?: number | null
          empresa_id?: string | null
          id?: string
          inclui_consultoria?: boolean
          inclui_suporte?: boolean
          inclui_treinamento?: boolean
          link_proposta?: string | null
          moeda?: string
          motivo_perda?: string | null
          nome: string
          observacoes?: string | null
          perda_motivos?: string[]
          periodo_contratado?: string | null
          prioridade?: string
          probabilidade?: number | null
          produto?: string
          proxima_acao?: string | null
          proximo_followup?: string | null
          quantidade_licencas?: number | null
          responsavel_id?: string | null
          status?: string
          tipo_licenca?: string | null
          tipo_venda?: string | null
          updated_at?: string
          valor_licenca?: number | null
          valor_total?: number | null
        }
        Update: {
          created_at?: string
          data_envio_proposta?: string | null
          data_prevista_fechamento?: string | null
          duracao_meses?: number | null
          empresa_id?: string | null
          id?: string
          inclui_consultoria?: boolean
          inclui_suporte?: boolean
          inclui_treinamento?: boolean
          link_proposta?: string | null
          moeda?: string
          motivo_perda?: string | null
          nome?: string
          observacoes?: string | null
          perda_motivos?: string[]
          periodo_contratado?: string | null
          prioridade?: string
          probabilidade?: number | null
          produto?: string
          proxima_acao?: string | null
          proximo_followup?: string | null
          quantidade_licencas?: number | null
          responsavel_id?: string | null
          status?: string
          tipo_licenca?: string | null
          tipo_venda?: string | null
          updated_at?: string
          valor_licenca?: number | null
          valor_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "negocios_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "negocios_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      negocios_contatos: {
        Row: {
          contato_id: string
          created_at: string
          id: string
          negocio_id: string
        }
        Insert: {
          contato_id: string
          created_at?: string
          id?: string
          negocio_id: string
        }
        Update: {
          contato_id?: string
          created_at?: string
          id?: string
          negocio_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "negocios_contatos_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "negocios_contatos_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocios"
            referencedColumns: ["id"]
          },
        ]
      }
      oportunidades: {
        Row: {
          contato_id: string | null
          created_at: string
          data_abertura: string
          data_prevista_fechamento: string | null
          empresa_id: string | null
          etapa: string
          id: string
          motivo_perda: string | null
          nome: string
          observacoes: string | null
          perda_motivos: string[]
          prioridade: string
          probabilidade: number | null
          proxima_acao: string | null
          proximo_followup: string | null
          responsavel_id: string | null
          updated_at: string
          valor_estimado: number | null
        }
        Insert: {
          contato_id?: string | null
          created_at?: string
          data_abertura?: string
          data_prevista_fechamento?: string | null
          empresa_id?: string | null
          etapa?: string
          id?: string
          motivo_perda?: string | null
          nome: string
          observacoes?: string | null
          perda_motivos?: string[]
          prioridade?: string
          probabilidade?: number | null
          proxima_acao?: string | null
          proximo_followup?: string | null
          responsavel_id?: string | null
          updated_at?: string
          valor_estimado?: number | null
        }
        Update: {
          contato_id?: string | null
          created_at?: string
          data_abertura?: string
          data_prevista_fechamento?: string | null
          empresa_id?: string | null
          etapa?: string
          id?: string
          motivo_perda?: string | null
          nome?: string
          observacoes?: string | null
          perda_motivos?: string[]
          prioridade?: string
          probabilidade?: number | null
          proxima_acao?: string | null
          proximo_followup?: string | null
          responsavel_id?: string | null
          updated_at?: string
          valor_estimado?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "oportunidades_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oportunidades_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oportunidades_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      proxima_acao_empresa: {
        Row: {
          atualizado_por: string | null
          contato_id: string | null
          created_at: string
          criado_por: string | null
          data_prevista: string | null
          descricao: string
          empresa_id: string
          hora: string | null
          id: string
          observacoes: string | null
          origem: string
          prioridade: string
          proximo_contato_sugerido_id: string | null
          responsavel_id: string | null
          status: string
          updated_at: string
        }
        Insert: {
          atualizado_por?: string | null
          contato_id?: string | null
          created_at?: string
          criado_por?: string | null
          data_prevista?: string | null
          descricao: string
          empresa_id: string
          hora?: string | null
          id?: string
          observacoes?: string | null
          origem?: string
          prioridade?: string
          proximo_contato_sugerido_id?: string | null
          responsavel_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          atualizado_por?: string | null
          contato_id?: string | null
          created_at?: string
          criado_por?: string | null
          data_prevista?: string | null
          descricao?: string
          empresa_id?: string
          hora?: string | null
          id?: string
          observacoes?: string | null
          origem?: string
          prioridade?: string
          proximo_contato_sugerido_id?: string | null
          responsavel_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proxima_acao_empresa_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proxima_acao_empresa_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proxima_acao_empresa_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proxima_acao_empresa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proxima_acao_empresa_proximo_contato_sugerido_id_fkey"
            columns: ["proximo_contato_sugerido_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proxima_acao_empresa_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
      responsaveis: {
        Row: {
          ativo: boolean
          created_at: string
          email: string | null
          id: string
          nome: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          email?: string | null
          id?: string
          nome: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          email?: string | null
          id?: string
          nome?: string
          updated_at?: string
        }
        Relationships: []
      }
      tarefa_contatos: {
        Row: {
          contato_id: string
          created_at: string
          id: string
          tarefa_id: string
        }
        Insert: {
          contato_id: string
          created_at?: string
          id?: string
          tarefa_id: string
        }
        Update: {
          contato_id?: string
          created_at?: string
          id?: string
          tarefa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_contatos_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_contatos_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefas"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefas: {
        Row: {
          concluida_em: string | null
          contato_id: string | null
          created_at: string
          data_vencimento: string | null
          empresa_id: string | null
          id: string
          observacoes: string | null
          prioridade: string
          responsavel_id: string | null
          status: string
          tipo: string | null
          titulo: string
          updated_at: string
        }
        Insert: {
          concluida_em?: string | null
          contato_id?: string | null
          created_at?: string
          data_vencimento?: string | null
          empresa_id?: string | null
          id?: string
          observacoes?: string | null
          prioridade?: string
          responsavel_id?: string | null
          status?: string
          tipo?: string | null
          titulo: string
          updated_at?: string
        }
        Update: {
          concluida_em?: string | null
          contato_id?: string | null
          created_at?: string
          data_vencimento?: string | null
          empresa_id?: string | null
          id?: string
          observacoes?: string | null
          prioridade?: string
          responsavel_id?: string | null
          status?: string
          tipo?: string | null
          titulo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarefas_contato_id_fkey"
            columns: ["contato_id"]
            isOneToOne: false
            referencedRelation: "contatos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefas_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "responsaveis"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      immutable_unaccent: { Args: { "": string }; Returns: string }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      unaccent: { Args: { "": string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

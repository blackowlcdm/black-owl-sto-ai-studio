export type ProjectStatus = "active" | "archived";
export type ProfileRole = "admin" | "operator";
export type GenerationJobStatus =
  | "queued"
  | "processing"
  | "submitted"
  | "completed"
  | "failed"
  | "cancelled";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  owner_id: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

export type GenerationJobRow = {
  id: string;
  user_id: string;
  project_id: string | null;
  provider: string;
  model: string;
  prompt: string;
  negative_prompt: string | null;
  settings: Record<string, unknown>;
  status: GenerationJobStatus;
  error_message: string | null;
  provider_job_id: string | null;
  provider_correlation_id: string | null;
  provider_expires_at: string | null;
  cancel_unavailable_at: string | null;
  result_metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  idempotency_key: string | null;
  attempt_count: number;
  max_attempts: number;
  available_at: string;
  lease_token: string | null;
  lease_expires_at: string | null;
  submitted_at: string | null;
  cancel_requested_at: string | null;
  estimated_cost_usd: number | null;
  request_location: string | null;
};

export type PromptType = "image" | "video";

export type PromptWorkflowSettings = {
  motionDirection?: string;
  cameraMovement?: string;
  loopInstructions?: string;
  duration?: string;
  aspectRatio?: string;
  [key: string]: unknown;
};

export type PromptTemplateRow = {
  id: string;
  title: string;
  prompt: string;
  negative_prompt: string | null;
  category: string;
  tags: string[];
  prompt_type: PromptType;
  workflow_settings: PromptWorkflowSettings;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type PromptTemplateFavoriteRow = {
  user_id: string;
  prompt_id: string;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          role: ProfileRole;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          role?: ProfileRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          role?: ProfileRole;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_events: {
        // Read-only for application roles: rows are written by the profile audit trigger.
        Row: {
          id: number;
          event_type: string;
          actor_id: string | null;
          target_user_id: string;
          details: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      projects: {
        Row: ProjectRow;
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          status?: ProjectStatus;
          owner_id: string;
          created_at?: string;
          updated_at?: string;
          archived_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          status?: ProjectStatus;
          owner_id?: string;
          created_at?: string;
          updated_at?: string;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      generation_jobs: {
        Row: GenerationJobRow;
        Insert: {
          user_id: string;
          project_id?: string | null;
          provider: string;
          model: string;
          prompt: string;
          negative_prompt?: string | null;
          settings?: Record<string, unknown>;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      higgsfield_submission_payloads: {
        Row: {
          job_id: string;
          idempotency_key: string;
          request_url: string;
          request_body: string;
          source_url_expires_at: string;
          created_at: string;
        };
        Insert: {
          job_id: string;
          idempotency_key: string;
          request_url: string;
          request_body: string;
          source_url_expires_at: string;
          created_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      higgsfield_webhook_events: {
        Row: {
          webhook_id: string;
          request_id: string;
          status: "completed" | "failed" | "nsfw";
          provider_expires_at: string | null;
          payload_sha256: string;
          received_at: string;
        };
        Insert: {
          webhook_id: string;
          request_id: string;
          status: "completed" | "failed" | "nsfw";
          provider_expires_at?: string | null;
          payload_sha256: string;
          received_at?: string;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      prompt_templates: {
        Row: PromptTemplateRow;
        Insert: {
          id?: string;
          title: string;
          prompt: string;
          negative_prompt?: string | null;
          category: string;
          tags?: string[];
          prompt_type?: PromptType;
          workflow_settings?: PromptWorkflowSettings;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          prompt?: string;
          negative_prompt?: string | null;
          category?: string;
          tags?: string[];
          prompt_type?: PromptType;
          workflow_settings?: PromptWorkflowSettings;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      prompt_template_favorites: {
        Row: PromptTemplateFavoriteRow;
        Insert: {
          user_id: string;
          prompt_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          prompt_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      transition_generation_job: {
        Args: {
          p_job_id: string;
          p_actor_id: string;
          p_next_status: "processing" | "completed" | "failed";
          p_error_message?: string | null;
          p_provider_job_id?: string | null;
          p_result_metadata?: Json;
        };
        Returns: GenerationJobRow[];
      };
      claim_video_generation_job: {
        Args: { p_lease_seconds?: number; p_job_id?: string | null; p_lane?: "all" | "submit" | "poll" };
        Returns: GenerationJobRow[];
      };
      store_higgsfield_submission_payload: {
        Args: {
          p_job_id: string;
          p_lease_token: string;
          p_idempotency_key: string;
          p_request_url: string;
          p_request_body: string;
          p_source_url_expires_at: string;
        };
        Returns: { request_url: string; request_body: string; source_url_expires_at: string }[];
      };
      record_higgsfield_provider_metadata: {
        Args: {
          p_job_id: string;
          p_lease_token: string;
          p_correlation_id?: string | null;
          p_expires_at?: string | null;
        };
        Returns: boolean;
      };
      resolve_video_generation_cancellation_race: {
        Args: { p_job_id: string; p_lease_token: string };
        Returns: boolean;
      };
      settle_higgsfield_cancellation: {
        Args: { p_job_id: string; p_lease_token: string };
        Returns: boolean;
      };
      record_higgsfield_webhook_event: {
        Args: {
          p_webhook_id: string;
          p_request_id: string;
          p_status: "completed" | "failed" | "nsfw";
          p_expires_at: string | null;
          p_payload_sha256: string;
        };
        Returns: boolean;
      };
      advance_video_generation_job: {
        Args: {
          p_job_id: string;
          p_lease_token: string;
          p_next_status: "submitted" | "processing" | "completed" | "failed" | "cancelled" | "retry" | "poll";
          p_provider_request_id?: string | null;
          p_result_metadata?: Json;
          p_error_message?: string | null;
          p_retry_delay_seconds?: number | null;
        };
        Returns: GenerationJobRow[];
      };
      request_video_generation_cancellation: {
        Args: { p_job_id: string };
        Returns: boolean;
      };
      admin_provision_operator: {
        Args: { p_user_id: string; p_display_name: string };
        Returns: undefined;
      };
      record_video_job_context: {
        Args: { p_job_id: string; p_estimated_cost_usd?: number | null; p_request_location?: string | null };
        Returns: boolean;
      };
      list_review_videos: {
        Args: {
          p_job_id?: string | null;
          p_owner_id?: string | null;
          p_project_id?: string | null;
          p_model?: string | null;
          p_from?: string | null;
          p_to?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          id: string;
          user_id: string;
          owner_name: string | null;
          project_id: string | null;
          project_name: string | null;
          model: string;
          prompt: string;
          video: Json | null;
          estimated_cost_usd: number | null;
          request_location: string | null;
          created_at: string;
          completed_at: string | null;
          total_count: number;
        }[];
      };
      list_project_results: {
        Args: {
          p_project_id: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          id: string;
          user_id: string;
          owner_name: string | null;
          project_id: string | null;
          provider: string;
          model: string;
          prompt: string;
          negative_prompt: string | null;
          settings: Record<string, unknown>;
          status: GenerationJobStatus;
          error_message: string | null;
          result_metadata: Record<string, unknown>;
          created_at: string;
          completed_at: string | null;
          total_count: number;
        }[];
      };
      list_review_video_filters: {
        Args: Record<string, never>;
        Returns: { kind: "owner" | "project" | "model"; value: string; label: string | null }[];
      };
      create_video_generation_job: {
        Args: {
          p_project_id: string | null;
          p_model: string;
          p_prompt: string;
          p_settings: Json;
          p_idempotency_key: string;
        };
        Returns: GenerationJobRow[];
      };
    };
    Enums: {
      profile_role: ProfileRole;
      project_status: ProjectStatus;
      generation_job_status: GenerationJobStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};

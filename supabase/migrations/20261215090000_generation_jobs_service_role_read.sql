-- The video worker (service_role) reads generation_jobs directly to validate
-- owned source assets and to poll cancel_requested_at
-- (src/lib/generation/supabase-video-job-store.ts). 20261126173000 revoked every
-- privilege from service_role and no later migration restored read access, so
-- those reads fail with "permission denied". Grant read-only access; all writes
-- remain restricted to the lease-checked SECURITY DEFINER RPCs.
GRANT SELECT ON TABLE public.generation_jobs TO service_role;

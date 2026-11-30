-- TEST first. No modification of demand, credit or invoice tables.
BEGIN;
ALTER TABLE public.kalkulacka_free_challenges ADD COLUMN IF NOT EXISTS terms_version text;
CREATE TABLE IF NOT EXISTS public.kalkulacka_terms_acceptance (
 auth_user_id uuid NOT NULL,
 firma_id bigint NOT NULL,
 version text NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(auth_user_id,firma_id,version)
);
ALTER TABLE public.kalkulacka_terms_acceptance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kalkulacka_terms_acceptance FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.kalkulacka_terms_acceptance TO service_role;
COMMIT;
SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND ((table_name='kalkulacka_free_challenges' AND column_name='terms_version') OR table_name='kalkulacka_terms_acceptance') ORDER BY table_name,column_name;

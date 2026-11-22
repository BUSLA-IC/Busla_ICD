-- Add configurable team capacity column (default = 5)
ALTER TABLE public.teams
ADD COLUMN IF NOT EXISTS max_members integer DEFAULT 5;

UPDATE public.teams
SET max_members = 5
WHERE max_members IS NULL OR max_members < 1;

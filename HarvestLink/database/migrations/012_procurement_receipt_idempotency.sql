-- Add retry-safe request identity to existing receipt history.
-- Existing receipts remain unchanged with a NULL idempotency key.
ALTER TABLE public.procurement_receipts
    ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_procurement_receipts_idempotency_key
    ON public.procurement_receipts (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

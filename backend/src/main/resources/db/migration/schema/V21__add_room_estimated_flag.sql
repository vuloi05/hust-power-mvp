-- V21: Add explicit room estimation provenance flag for Round 25 complete HUST room catalog.
-- Only the 17 field-verified Round 2 rooms retain is_estimated = FALSE;
-- newly added verified HUST room-directory/schedule rooms carry is_estimated = TRUE.

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS is_estimated BOOLEAN NOT NULL DEFAULT FALSE;

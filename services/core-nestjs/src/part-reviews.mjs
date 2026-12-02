import { z } from 'zod';

export const partFields = {
  partType: z.enum(['Llanta', 'Frenos', 'Kit de arrastre', 'Batería', 'Aceite', 'Otra pieza']).optional(),
  partName: z.string().trim().min(1).max(60).optional(),
  partPosition: z.enum(['General', 'Delantera', 'Trasera']).optional(),
  reviewDueAt: z.iso.datetime({ offset: true }).optional(),
  reviewKilometers: z.int().positive().max(2147483647).optional(),
};

export const createPartReviews = `
  CREATE TABLE IF NOT EXISTS part_reviews (
    event_id uuid PRIMARY KEY REFERENCES vehicle_events(id) ON DELETE CASCADE,
    motorcycle_id uuid NOT NULL REFERENCES motorcycles(id) ON DELETE CASCADE,
    part_key text NOT NULL,
    part_label text NOT NULL,
    part_position text NOT NULL,
    due_at timestamptz,
    kilometers integer,
    mileage_reached_at timestamptz,
    status text NOT NULL CHECK (status IN ('PENDING','SENT','REPLACED','UNSCHEDULED')),
    occurred_at timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS part_reviews_pending ON part_reviews(motorcycle_id, part_key)
    WHERE status = 'PENDING';
  CREATE INDEX IF NOT EXISTS part_reviews_latest ON part_reviews(motorcycle_id, part_key, occurred_at DESC);
`;

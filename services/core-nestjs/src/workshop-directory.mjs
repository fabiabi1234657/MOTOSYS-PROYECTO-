import { z } from 'zod';
import { enqueue } from './catalog.mjs';
import { inTransaction } from './postgres-transaction.mjs';

const text = max => z.string().trim().min(1).max(max);
const phone = z.string().trim().regex(/^\+[1-9]\d{7,14}$/);
const brands = z.enum(['Yamaha', 'Bajaj', 'Honda']);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const year = z.int().min(1900).max(2100);
const sku = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,40}$/);
const availability = z.enum(['IN_STOCK', 'ON_ORDER', 'OUT_OF_STOCK']);

export const directorySchemas = {
  profile: z.strictObject({
    city: text(80), neighborhood: text(80), address: text(160),
    phone: phone.optional(), whatsapp: phone.optional(),
    latitude: latitude.optional(), longitude: longitude.optional(),
    requestedBrand: brands.optional(), applicationNote: text(350).optional(),
  }),
  listing: z.strictObject({
    sku, name: text(100), manufacturer: text(80),
    origin: z.enum(['ORIGINAL', 'COMPATIBLE', 'UNVERIFIED']),
    availability,
    warranty: text(160).optional(),
    compatibility: text(1800),
  }),
  stock: z.strictObject({ sku, availability }),
  review: z.strictObject({
    decision: z.enum(['APPROVE', 'UNPUBLISH']),
    brand: brands.optional(), evidence: text(350).optional(),
  }),
  search: z.strictObject({
    city: text(80).optional(), neighborhood: text(80).optional(), part: text(100).optional(),
    make: text(80).optional(), model: text(80).optional(), year: year.optional(),
    kind: z.enum(['AUTHORIZED', 'INDEPENDENT']).optional(),
    latitude: latitude.optional(), longitude: longitude.optional(),
    offset: z.int().min(0).max(10000).optional(),
  }),
};

export const createWorkshopDirectory = `
  ALTER TABLE workshops ADD COLUMN IF NOT EXISTS directory_profile jsonb,
    ADD COLUMN IF NOT EXISTS directory_status text NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS verified_brand text,
    ADD COLUMN IF NOT EXISTS verification_evidence text,
    ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
  ALTER TABLE workshop_products ADD COLUMN IF NOT EXISTS directory_listing jsonb,
    ADD COLUMN IF NOT EXISTS stock_updated_at timestamptz;
  ALTER TABLE motorcycles ADD COLUMN IF NOT EXISTS model_year integer CHECK (model_year BETWEEN 1900 AND 2100);
`;

export function parseCompatibility(value) {
  const rows = value.split(';').map(entry => entry.split('|').map(field => field.trim()));
  if (rows.length > 20 || rows.some(row => row.length !== 3 || !row[0] || !row[1]
      || row[0].length > 80 || row[1].length > 80 || !/^(19\d{2}|20\d{2}|2100)$/.test(row[2]))) {
    return undefined;
  }
  return rows.map(([make, model, modelYear]) => ({ make, model, year: Number(modelYear) }));
}

const profileColumns = `id, name, directory_status AS status, verified_brand AS "verifiedBrand",
  reviewed_at AS "reviewedAt", directory_profile AS profile, verification_evidence AS evidence`;
const withoutPrivateProfile = `directory_profile - 'applicationNote' - 'requestedBrand'`;

export function directoryHandlers({ db, authenticate, validate, failure }) {
  async function authorizedWorkshop(req) {
    const { account } = await authenticate(req);
    const id = validate(z.uuid(), req.params.workshopId).toLowerCase();
    if (account.role !== 'SUPER_ADMIN' && (account.role !== 'WORKSHOP_ADMIN' || account.workshopId !== id)) {
      throw failure(403, 'Taller fuera de tu ámbito.');
    }
    return { account, id };
  }

  function requireRow(rows) {
    if (!rows.length) throw failure(404, 'Taller no encontrado.');
    return rows[0];
  }

  function checkCoordinates(value) {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      throw failure(400, 'Indica latitud y longitud juntas.');
    }
  }

  return {
    async searchDirectory(body, req) {
      await authenticate(req);
      const input = validate(directorySchemas.search, body);
      checkCoordinates(input);
      const { rows } = await db.query(`
        SELECT w.id AS "workshopId", w.name AS "workshopName", w.verified_brand AS "verifiedBrand",
          ${withoutPrivateProfile} AS profile, p.sku, p.name AS "partName", p.listing, p."stockUpdatedAt",
          CASE WHEN $8::float8 IS NOT NULL AND w.directory_profile ? 'latitude' THEN
            round((6371 * acos(least(1.0, greatest(-1.0,
              sin(radians($8)) * sin(radians((w.directory_profile->>'latitude')::float8)) +
              cos(radians($8)) * cos(radians((w.directory_profile->>'latitude')::float8)) *
              cos(radians((w.directory_profile->>'longitude')::float8) - radians($9::float8))
            ))))::numeric,1)::float8 END AS "distanceKm"
        FROM workshops w
        LEFT JOIN LATERAL (
          SELECT sku, name, directory_listing AS listing, stock_updated_at AS "stockUpdatedAt"
          FROM workshop_products p
          WHERE p.workshop_id=w.id AND p.directory_listing IS NOT NULL
            AND ($4::text IS NULL OR strpos(lower(p.name),lower($4))>0 OR lower(p.sku)=lower($4))
            AND EXISTS (SELECT 1 FROM jsonb_array_elements(directory_listing->'compatibility') c
              WHERE ($5::text IS NULL OR lower(c->>'make')=lower($5))
                AND ($6::text IS NULL OR lower(c->>'model')=lower($6))
                AND ($7::int IS NULL OR (c->>'year')::int=$7))
        ) p ON true
        WHERE w.directory_status='APPROVED' AND w.directory_profile IS NOT NULL
          AND ($1::text IS NULL OR strpos(lower(w.directory_profile->>'city'), lower($1))>0)
          AND ($2::text IS NULL OR strpos(lower(w.directory_profile->>'neighborhood'), lower($2))>0)
          AND ($3::text IS NULL OR (w.verified_brand IS NOT NULL)=($3='AUTHORIZED'))
          AND (p.sku IS NOT NULL OR ($4 IS NULL AND $5 IS NULL AND $6 IS NULL AND $7 IS NULL))
        ORDER BY "distanceKm" NULLS LAST,w.name,w.id,p.sku
        LIMIT 21 OFFSET $10
        `, [input.city, input.neighborhood, input.kind, input.part, input.make, input.model,
        input.year, input.latitude, input.longitude, input.offset ?? 0]);
      const next = (input.offset ?? 0) + 20;
      return { items: rows.slice(0, 20), nextOffset: rows.length > 20 && next <= 10000 ? next : null };
    },

    async directoryProfile(req) {
      const { id } = await authorizedWorkshop(req);
      return requireRow((await db.query(`SELECT ${profileColumns} FROM workshops WHERE id=$1`, [id])).rows);
    },

    async saveDirectoryProfile(body, req) {
      const { id } = await authorizedWorkshop(req);
      const profile = validate(directorySchemas.profile, body);
      checkCoordinates(profile);
      if (!profile.phone && !profile.whatsapp) throw failure(400, 'Indica un teléfono o WhatsApp del taller.');
      return inTransaction(db, async client => {
        const current = requireRow((await client.query(`SELECT ${profileColumns} FROM workshops WHERE id=$1 FOR UPDATE`, [id])).rows);
        const requiresReview = current.status !== 'APPROVED' ||
          ['city','neighborhood','address','latitude','longitude','requestedBrand'].some(key => current.profile?.[key] !== profile[key]);
        return requireRow((await client.query(`UPDATE workshops SET directory_profile=$2,
          directory_status=CASE WHEN $3 THEN 'PENDING' ELSE directory_status END,
          verified_brand=CASE WHEN $3 THEN NULL ELSE verified_brand END,
          verification_evidence=CASE WHEN $3 THEN NULL ELSE verification_evidence END,
          reviewed_at=CASE WHEN $3 THEN NULL ELSE reviewed_at END
          WHERE id=$1 RETURNING ${profileColumns}`, [id,profile,requiresReview])).rows);
      });
    },

    async directoryInbox(req) {
      const { account } = await authenticate(req);
      if (account.role !== 'SUPER_ADMIN') throw failure(403, 'Acceso restringido.');
      return (await db.query(`SELECT ${profileColumns}, document_id FROM workshops
        WHERE directory_profile IS NOT NULL
        ORDER BY (directory_status='PENDING') DESC, name, id LIMIT 100`)).rows;
    },

    async reviewDirectoryProfile(body, req) {
      const { account, id } = await authorizedWorkshop(req);
      if (account.role !== 'SUPER_ADMIN') throw failure(403, 'Acceso restringido.');
      const input = validate(directorySchemas.review, body);
      if ((input.decision === 'UNPUBLISH' && (input.brand || input.evidence)) ||
          (Boolean(input.brand) !== Boolean(input.evidence))) {
        throw failure(400, 'Para acreditar una marca, indica la fuente de verificación.');
      }
      return inTransaction(db, async client => {
        const row = requireRow((await client.query(`UPDATE workshops
          SET directory_status=$2, verified_brand=$3, verification_evidence=$4, reviewed_at=now()
          WHERE id=$1 AND directory_profile IS NOT NULL RETURNING ${profileColumns}`,
        [id,input.decision === 'APPROVE' ? 'APPROVED' : 'UNPUBLISHED',input.brand,input.evidence])).rows);
        await enqueue(client, 'audit', { actorId: account.id, action: 'WORKSHOP_DIRECTORY_REVIEW',
          subjectId: id, outcome: row.verifiedBrand ?? row.status, recordedAt: new Date().toISOString() });
        return row;
      });
    },

    async directoryInventory(req) {
      const { id } = await authorizedWorkshop(req);
      return (await db.query(`SELECT sku,name,directory_listing AS listing,stock_updated_at AS "stockUpdatedAt"
        FROM workshop_products WHERE workshop_id=$1 ORDER BY sku LIMIT 100`, [id])).rows;
    },

    async saveDirectoryListing(body, req) {
      const { id } = await authorizedWorkshop(req);
      const { sku: code, name, compatibility, ...attributes } = validate(directorySchemas.listing, body);
      const models = parseCompatibility(compatibility);
      if (!models) throw failure(400, 'Usa Marca | Modelo | Año. Separa los modelos con punto y coma.');
      try {
        return (await db.query(`INSERT INTO workshop_products(workshop_id,sku,name,directory_listing,stock_updated_at)
          VALUES ($1,$2,$3,$4,clock_timestamp()) ON CONFLICT (workshop_id,sku) DO UPDATE
          SET name=EXCLUDED.name,directory_listing=EXCLUDED.directory_listing,stock_updated_at=EXCLUDED.stock_updated_at
          RETURNING sku,name,directory_listing AS listing,stock_updated_at AS "stockUpdatedAt"`,
        [id,code,name,{...attributes,compatibility:models}])).rows[0];
      } catch (error) {
        if (error.code === '23503') throw failure(404, 'Taller no encontrado.');
        throw error;
      }
    },

    async updateDirectoryStock(body, req) {
      const { id } = await authorizedWorkshop(req);
      const { sku: code, availability: status } = validate(directorySchemas.stock, body);
      const { rows } = await db.query(`UPDATE workshop_products SET
        directory_listing=jsonb_set(directory_listing,'{availability}',to_jsonb($3::text)),
        stock_updated_at=clock_timestamp()
        WHERE workshop_id=$1 AND sku=$2 AND directory_listing IS NOT NULL
        RETURNING sku,name,directory_listing AS listing,stock_updated_at AS "stockUpdatedAt"`,
      [id,code,status]);
      if (!rows.length) throw failure(404, 'Primero publica este SKU en el inventario.');
      return rows[0];
    },
  };
}

-- T28: unifica las migraciones en backend/sql/migraciones/.
ALTER TABLE productos
ADD COLUMN IF NOT EXISTS imagen_url TEXT;

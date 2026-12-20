ALTER TABLE stations ADD COLUMN catalog_visible boolean NOT NULL DEFAULT true;
ALTER TABLE trains ADD COLUMN catalog_visible boolean NOT NULL DEFAULT true;

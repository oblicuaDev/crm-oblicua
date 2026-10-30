-- Sedes (locations): sucursales u oficinas de la organización
CREATE TABLE IF NOT EXISTS locations (
  id              uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id uuid        NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            text        NOT NULL CHECK (char_length(trim(name)) > 0),
  address         text,
  phone           text,
  email           text,
  active          boolean     NOT NULL DEFAULT true,
  created_by      uuid        REFERENCES profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS locations_org_idx ON locations (organization_id);

-- updated_at automático
CREATE OR REPLACE FUNCTION set_locations_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS locations_updated_at ON locations;
CREATE TRIGGER locations_updated_at
  BEFORE UPDATE ON locations
  FOR EACH ROW EXECUTE FUNCTION set_locations_updated_at();

-- RLS
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "locations_select" ON locations;
CREATE POLICY "locations_select" ON locations
  FOR SELECT USING (
    organization_id = (SELECT organization_id FROM profiles WHERE id = auth.uid() AND deleted_at IS NULL)
  );

DROP POLICY IF EXISTS "locations_insert" ON locations;
CREATE POLICY "locations_insert" ON locations
  FOR INSERT WITH CHECK (
    organization_id = (SELECT organization_id FROM profiles WHERE id = auth.uid() AND deleted_at IS NULL)
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('superadmin', 'admin')
  );

DROP POLICY IF EXISTS "locations_update" ON locations;
CREATE POLICY "locations_update" ON locations
  FOR UPDATE USING (
    organization_id = (SELECT organization_id FROM profiles WHERE id = auth.uid() AND deleted_at IS NULL)
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('superadmin', 'admin')
  );

DROP POLICY IF EXISTS "locations_delete" ON locations;
CREATE POLICY "locations_delete" ON locations
  FOR DELETE USING (
    organization_id = (SELECT organization_id FROM profiles WHERE id = auth.uid() AND deleted_at IS NULL)
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('superadmin', 'admin')
  );

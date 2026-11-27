CREATE TABLE IF NOT EXISTS documents (
  id text PRIMARY KEY,
  type text NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id text NOT NULL REFERENCES documents,
  number integer NOT NULL,
  pdf bytea NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','extracting','extracted','failed')),
  attempt integer NOT NULL DEFAULT 1,
  lease_until timestamptz,
  parsed_text text,
  error text,
  UNIQUE (document_id, number)
);
CREATE TABLE IF NOT EXISTS extraction_runs (
  version_id uuid NOT NULL REFERENCES versions,
  attempt integer NOT NULL,
  prompt text,
  raw_response text,
  outcome text,
  PRIMARY KEY (version_id, attempt)
);
CREATE TABLE IF NOT EXISTS extracted_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES versions,
  field text NOT NULL,
  value jsonb,
  evidence text,
  gap_reason text,
  previous_id uuid REFERENCES extracted_values,
  UNIQUE (version_id, field)
);
CREATE TABLE IF NOT EXISTS reviews (
  value_id uuid PRIMARY KEY REFERENCES extracted_values,
  decision text NOT NULL CHECK (decision IN ('approved','corrected')),
  corrected_value jsonb,
  note text,
  carried_from uuid REFERENCES reviews(value_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS versions_active ON versions(status, lease_until) WHERE status IN ('queued','extracting');

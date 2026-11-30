BEGIN;

-- Keep every previous numeric amount in USD. No conversion, reset, role or policy change.
ALTER TABLE app.hosted_call_daily
  ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'BRL'));
ALTER TABLE app.hosted_call_daily DROP CONSTRAINT hosted_call_daily_pkey;
ALTER TABLE app.hosted_call_daily ADD PRIMARY KEY (period, currency);
ALTER TABLE app.hosted_call_records DROP CONSTRAINT hosted_call_records_check;
ALTER TABLE app.hosted_call_records ADD CONSTRAINT hosted_call_records_record_check CHECK ((
  jsonb_typeof(record) = 'object'
  AND record->>'condominiumId' = condominium_id::text
  AND record->>'requestHash' = request_hash
  AND record->>'currency' IN ('USD', 'BRL')
  AND jsonb_typeof(record->'documentVersionIds') = 'array'
  AND record->>'status' IN ('reserved', 'dispatched', 'completed', 'uncertain', 'cancelled', 'invalidated')
  AND octet_length(record::text) <= 1100000
) IS TRUE);

COMMIT;

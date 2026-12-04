-- Al-Falaah: writes out the masjid's data as INSERT statements.
--
-- Supabase's free plan keeps no backups, so the operator takes them with
-- `python -m scripts.backup` (in backend/), which runs this file. The same
-- file is run by database/tests/backup.test.mjs, which restores what it
-- produces into an empty database and compares.
--
-- This file only defines a temporary function for the current connection. It
-- reads; it changes nothing. Call it with:
--
--     SELECT statement FROM pg_temp.alfalaah_backup() ORDER BY seq;
--
-- What is written:
--   * the sign-in accounts (auth.users, auth.identities), so administrators
--     can still sign in after a restore;
--   * every table in the public schema, parents before children;
--   * the content version, last, raised well above the saved value so that
--     every phone downloads the restored content.
-- What is left out: short-lived working tables that mean nothing after a
-- restore (the rate-limit log and the record of sent pushes).
--
-- The output holds admin email addresses, password hashes and push tokens.
-- Treat it as a secret.

CREATE OR REPLACE FUNCTION pg_temp.alfalaah_backup()
RETURNS TABLE (seq BIGINT, statement TEXT)
LANGUAGE plpgsql
AS $$
DECLARE
    c_skip CONSTANT TEXT[] := ARRAY['admin_write_log', 'push_messages', 'push_batches'];
    c_auth CONSTANT TEXT[] := ARRAY['users', 'identities'];
    v_pending OID[] := ARRAY[]::OID[];
    v_more OID[];
    v_table OID;
    v_name TEXT;
    v_columns TEXT;
    v_values TEXT;
    v_always BOOLEAN;
    v_order TEXT;
    v_template TEXT;
    v_line TEXT;
    v_progress BOOLEAN;
BEGIN
    seq := 0;

    IF to_regnamespace('auth') IS NOT NULL THEN
        SELECT coalesce(array_agg(c.oid ORDER BY array_position(c_auth, c.relname::text)), v_pending)
        INTO v_pending
        FROM pg_class c
        WHERE c.relnamespace = to_regnamespace('auth') AND c.relkind = 'r'
          AND c.relname::text = ANY (c_auth);
    END IF;

    SELECT coalesce(array_agg(c.oid ORDER BY c.relname), ARRAY[]::OID[])
    INTO v_more
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname::text <> ALL (c_skip) AND c.relname <> 'content_versions';
    v_pending := v_pending || v_more;

    WHILE cardinality(v_pending) > 0 LOOP
        v_progress := false;
        FOREACH v_table IN ARRAY v_pending LOOP
            -- A table waits until every table it points to has been written.
            IF EXISTS (
                SELECT 1 FROM pg_constraint k
                WHERE k.contype = 'f' AND k.conrelid = v_table
                  AND k.confrelid <> v_table AND k.confrelid = ANY (v_pending)
            ) THEN
                CONTINUE;
            END IF;

            SELECT format('%I.%I', n.nspname, c.relname) INTO v_name
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.oid = v_table;

            -- Columns the database works out by itself cannot be written back.
            SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum),
                   string_agg(format('quote_nullable(t.%I::text)', a.attname), ', ' ORDER BY a.attnum),
                   coalesce(bool_or(a.attidentity = 'a'), false)
            INTO v_columns, v_values, v_always
            FROM pg_attribute a
            WHERE a.attrelid = v_table AND a.attnum > 0 AND NOT a.attisdropped
              AND a.attgenerated = '';

            -- The same rows always come out in the same order.
            SELECT string_agg(format('t.%I', a.attname), ', '
                              ORDER BY array_position(i.indkey::int2[], a.attnum))
            INTO v_order
            FROM pg_index i
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[])
            WHERE i.indrelid = v_table AND i.indisprimary;

            v_template := format(
                'INSERT INTO %s (%s)%s VALUES (%%s);',
                v_name, v_columns,
                CASE WHEN v_always THEN ' OVERRIDING SYSTEM VALUE' ELSE '' END
            );
            FOR v_line IN EXECUTE format(
                'SELECT format(%L, concat_ws('', '', %s)) FROM %s AS t ORDER BY %s',
                v_template, v_values, v_name, coalesce(v_order, 't::text')
            ) LOOP
                seq := seq + 1;
                statement := v_line;
                RETURN NEXT;
            END LOOP;

            v_pending := array_remove(v_pending, v_table);
            v_progress := true;
        END LOOP;
        IF NOT v_progress THEN
            RAISE EXCEPTION 'The remaining tables refer to each other in a circle.';
        END IF;
    END LOOP;

    -- Restoring the rows above raises the content version from 1 again. A
    -- phone must never be shown a version number it has already seen with
    -- other content, and the live database may have moved on after this
    -- backup was taken, so the restored version starts well above the saved
    -- one.
    FOR v_line IN
        SELECT format(
            'INSERT INTO public.content_versions AS v (masjid_id, version, changed_at) '
            || 'VALUES (%L, %s, now()) ON CONFLICT (masjid_id) DO UPDATE '
            || 'SET version = greatest(v.version, EXCLUDED.version), changed_at = now();',
            c.masjid_id, c.version + 1000
        )
        FROM public.content_versions c
        ORDER BY c.masjid_id
    LOOP
        seq := seq + 1;
        statement := v_line;
        RETURN NEXT;
    END LOOP;
END $$;

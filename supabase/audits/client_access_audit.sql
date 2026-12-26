-- What can the public (anon) key and any signed-in user reach?
-- Read only: SELECTs on the catalog, no data is read or changed. Run each block
-- in the Supabase SQL editor.

-- 1. Tables a client role can touch while row level security is OFF. Every row
--    here is a table anyone with the app's public key can read or change.
SELECT c.relname AS table_name, g.grantee,
       string_agg(DISTINCT g.privilege_type, ', ') AS privileges
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN information_schema.role_table_grants g
  ON g.table_schema = n.nspname AND g.table_name = c.relname
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
  AND g.grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY 1, 2
ORDER BY 1, 2;

-- 2. Policies open to everyone: "true" as the condition, or the public role.
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (qual = 'true' OR with_check = 'true' OR roles && ARRAY['anon', 'public']::name[])
ORDER BY tablename, policyname;

-- 3. Functions that run with the owner's rights and that a client can call.
--    Expected after 122: current_user_hotel_role, current_user_hotel_group_member
--    and trigger functions only.
SELECT p.oid::regprocedure AS function,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS signed_in
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
  AND (has_function_privilege('anon', p.oid, 'EXECUTE')
    OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
ORDER BY 1;

-- 4. Views that bypass the reader's own rights.
SELECT c.relname AS view_name, c.reloptions
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'v'
  AND NOT coalesce('security_invoker=true' = ANY (c.reloptions)
    OR 'security_invoker=on' = ANY (c.reloptions), false)
  AND has_table_privilege('anon', c.oid, 'SELECT')
ORDER BY 1;

-- 5. Storage buckets and whether anyone can read them by address.
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY public DESC, id;

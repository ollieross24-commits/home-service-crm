UPDATE roles SET permissions = array(SELECT p FROM unnest(permissions) p WHERE p NOT LIKE 'ai.%') WHERE permissions && ARRAY['ai.use','ai.act']::text[];

-- q484 — proves the prompt store's guarantees on a real database, and leaves NOTHING behind: the block ends by raising, so
-- Postgres rolls every row back, and the verdict is in the error text (PROMPT_STORE_SELFTEST_OK ...). Immutable tables cannot
-- be cleaned up after a test, which is why this never commits.
--   exec_sql(query := <this file>)   -> an error whose message starts with PROMPT_STORE_SELFTEST_OK
DO $t$
DECLARE n INT;
BEGIN
  INSERT INTO prompt_versions (key, version, body, sha256, created_by) VALUES ('selftest.x', 1, 'one', repeat('a', 64), 'selftest');
  INSERT INTO prompt_versions (key, version, body, sha256, created_by) VALUES ('selftest.x', 2, 'two', repeat('b', 64), 'selftest');
  INSERT INTO prompt_labels (key, label, version, updated_by) VALUES ('selftest.x', 'production', 1, 'selftest');
  UPDATE prompt_labels SET version = 2, updated_by = 'Hataf' WHERE key = 'selftest.x' AND label = 'production';
  SELECT count(*) INTO n FROM prompt_label_changes WHERE key = 'selftest.x' AND changed_by IN ('selftest', 'Hataf');
  IF n <> 2 THEN RAISE EXCEPTION 'history rows: expected 2, got %', n; END IF;
  BEGIN UPDATE prompt_versions SET body = 'z' WHERE key = 'selftest.x'; RAISE EXCEPTION 'a version was updated';
  EXCEPTION WHEN restrict_violation THEN NULL; END;
  BEGIN DELETE FROM prompt_versions WHERE key = 'selftest.x'; RAISE EXCEPTION 'a version was deleted';
  EXCEPTION WHEN restrict_violation THEN NULL; END;
  BEGIN UPDATE prompt_label_changes SET changed_by = 'x' WHERE key = 'selftest.x'; RAISE EXCEPTION 'a history row was updated';
  EXCEPTION WHEN restrict_violation THEN NULL; END;
  BEGIN DELETE FROM prompt_label_changes WHERE key = 'selftest.x'; RAISE EXCEPTION 'a history row was deleted';
  EXCEPTION WHEN restrict_violation THEN NULL; END;
  BEGIN INSERT INTO prompt_labels (key, label, version, updated_by) VALUES ('selftest.x', 'candidate', 9, 's'); RAISE EXCEPTION 'a label pointed at a missing version';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN INSERT INTO prompt_labels (key, label, version, updated_by) VALUES ('selftest.x', 'staging', 1, 's'); RAISE EXCEPTION 'an unknown label was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO prompt_versions (key, version, body, sha256, created_by) VALUES ('selftest.x', 1, 'dup', repeat('c', 64), 's'); RAISE EXCEPTION 'a version number was reused';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  RAISE EXCEPTION 'PROMPT_STORE_SELFTEST_OK history_rows=%', n;
END
$t$;

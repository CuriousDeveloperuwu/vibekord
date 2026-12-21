CREATE VIRTUAL TABLE messages_search_trigram USING fts5(content, content='messages', content_rowid='id', tokenize='trigram');
--> statement-breakpoint
INSERT INTO messages_search_trigram(messages_search_trigram) VALUES ('rebuild');
--> statement-breakpoint
CREATE TRIGGER messages_search_trigram_insert AFTER INSERT ON messages BEGIN
  INSERT INTO messages_search_trigram(rowid, content) VALUES (new.id, new.content);
END;
--> statement-breakpoint
CREATE TRIGGER messages_search_trigram_delete AFTER DELETE ON messages BEGIN
  INSERT INTO messages_search_trigram(messages_search_trigram, rowid, content) VALUES ('delete', old.id, old.content);
END;
--> statement-breakpoint
CREATE TRIGGER messages_search_trigram_update AFTER UPDATE OF content ON messages
WHEN old.content IS NOT new.content BEGIN
  INSERT INTO messages_search_trigram(messages_search_trigram, rowid, content) VALUES ('delete', old.id, old.content);
  INSERT INTO messages_search_trigram(rowid, content) VALUES (new.id, new.content);
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE files_search_trigram USING fts5(original_name, content='files', content_rowid='id', tokenize='trigram');
--> statement-breakpoint
INSERT INTO files_search_trigram(files_search_trigram) VALUES ('rebuild');
--> statement-breakpoint
CREATE TRIGGER files_search_trigram_insert AFTER INSERT ON files BEGIN
  INSERT INTO files_search_trigram(rowid, original_name) VALUES (new.id, new.original_name);
END;
--> statement-breakpoint
CREATE TRIGGER files_search_trigram_delete AFTER DELETE ON files BEGIN
  INSERT INTO files_search_trigram(files_search_trigram, rowid, original_name) VALUES ('delete', old.id, old.original_name);
END;
--> statement-breakpoint
CREATE TRIGGER files_search_trigram_update AFTER UPDATE OF original_name ON files
WHEN old.original_name IS NOT new.original_name BEGIN
  INSERT INTO files_search_trigram(files_search_trigram, rowid, original_name) VALUES ('delete', old.id, old.original_name);
  INSERT INTO files_search_trigram(rowid, original_name) VALUES (new.id, new.original_name);
END;

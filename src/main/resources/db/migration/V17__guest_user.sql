ALTER TABLE users ADD COLUMN is_guest BOOLEAN NOT NULL DEFAULT FALSE;
-- password hashes are salted, so they're unique anyway; a UNIQUE constraint on them protects nothing
ALTER TABLE users DROP CONSTRAINT users_password_hash_key;
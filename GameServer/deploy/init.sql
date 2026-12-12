-- SPDX-License-Identifier: Apache-2.0
-- The official PostgreSQL image executes this once on an empty volume.
\getenv egs_password EGS_DB_PASSWORD
CREATE ROLE egs LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB PASSWORD :'egs_password';
GRANT USAGE, CREATE ON SCHEMA public TO egs;

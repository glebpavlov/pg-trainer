-- Development bootstrap. Runs only when the Docker volume is created for the first time.

CREATE ROLE trainer_app LOGIN PASSWORD 'trainer_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE trainer_sandbox_owner LOGIN PASSWORD 'trainer_sandbox_owner_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE trainer_sandbox_runner LOGIN PASSWORD 'trainer_sandbox_runner_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

CREATE DATABASE pg_trainer OWNER trainer_app;
CREATE DATABASE pg_trainer_sandbox OWNER trainer_sandbox_owner;

REVOKE CONNECT ON DATABASE pg_trainer FROM PUBLIC;
REVOKE CONNECT ON DATABASE pg_trainer_sandbox FROM PUBLIC;

\connect pg_trainer_sandbox

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE TEMP ON DATABASE pg_trainer_sandbox FROM PUBLIC;
GRANT CONNECT ON DATABASE pg_trainer_sandbox TO trainer_sandbox_runner;

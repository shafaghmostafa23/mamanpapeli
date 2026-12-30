# Mandatory engineering gates
Read and follow docs/engineering-standards.md before changes. Apply nested guidelines too.
Use a dedicated branch and isolated staging. Run regression tests, typechecks and the same benchmark per phase. Record the before/after numbers, security checks and rollback path. Never deploy to production or change production settings without separate explicit owner approval. Do not log secrets, upload contents or user identifiers.

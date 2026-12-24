#!/bin/sh
# PostgreSQL's entrypoint runs this last, once, when a new database is complete.
touch "$PGDATA/wiblet-ready"

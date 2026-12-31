# The daily backup with its script inside, for where Wiblet's folder isn't on the server, such as Coolify.
FROM postgres:19
COPY scripts/backup.sh /scripts/backup.sh
CMD ["sh", "/scripts/backup.sh"]

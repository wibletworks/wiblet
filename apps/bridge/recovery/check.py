"""Run only against a new, disconnected PostgreSQL container."""
from os import environ
from pathlib import Path
from select import select
from subprocess import PIPE, Popen, check_output, run
from time import sleep
from uuid import uuid4

if not __debug__:
    raise RuntimeError('Enable Python assertions')

endpoint = environ.get('DOCKER_HOST') or check_output(
    ['docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], text=True, timeout=10
).strip()
if not endpoint.startswith('unix:///'):
    raise RuntimeError('Use a local Docker socket')
docker = ['docker', '--host', endpoint]

here = Path(__file__).resolve().parent
name = str(uuid4())
container = check_output([
    *docker, 'run', '--rm', '--detach', '--pull=never', '--network=none',
    '--name', 'journal-' + name, '--env', 'POSTGRES_HOST_AUTH_METHOD=trust',
    'postgres:17.11',
], text=True).strip()


def query(statement, error=None):
    result = run(psql, input=statement, text=True, capture_output=True, timeout=10)
    if error:
        if result.returncode and error in result.stderr:
            return
        raise RuntimeError(result.stderr or 'Unexpected success')
    if result.returncode:
        raise RuntimeError(result.stderr)
    return result.stdout.strip().splitlines()


def copy(previous='NULL', fetch='FETCH 16 FROM records;', end='COMMIT', source=name, stage='test'):
    return f"""BEGIN ISOLATION LEVEL REPEATABLE READ;
        SELECT recovery.start_copy('{stage}', '{source}', {previous});
        {fetch}
        {end};"""


def token(value):
    return "'" + value + "'"


policy = "INSERT INTO live.policy VALUES (true, 1, 10, 1, 1, 'clock', '{}');"
attempt = """INSERT INTO live.attempts(form,key,receipt,seal,sealed_by,act,rush)
    VALUES ('sample','abcdefghijklmnop',gen_random_uuid(),decode(repeat('ab',32),'hex'),'sample','send',false);"""

try:
    inside = [*docker, 'exec', '-i', container]
    psql = inside + ['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres']
    for _ in range(60):
        if not run(inside + ['pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres']).returncode:
            break
        sleep(.25)
    else:
        raise RuntimeError('Database did not start')
    query((here.parent / 'src/live.sql').read_text() + f"""
        INSERT INTO live.bridge(stage,name) VALUES ('test','{name}');
        CREATE ROLE visitor;
        GRANT USAGE ON SCHEMA live TO visitor;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA live TO visitor;
        REVOKE INSERT, UPDATE, DELETE ON live.bridge FROM visitor;
        """ + (here / 'journal.sql').read_text())

    query('SET ROLE visitor; DELETE FROM recovery.journal;', 'permission denied')
    query('SET ROLE visitor; SELECT * FROM recovery.marks;', 'permission denied')
    query('TRUNCATE live.attempts;', 'Truncate has no row images')
    query('BEGIN; ' + policy + attempt + 'ROLLBACK;')
    assert query('SELECT count(*) FROM recovery.journal;') == ['0']
    query('SET ROLE visitor; ' + policy)
    query("UPDATE live.policy SET boot = repeat('x', 262145);", 'Journal change exceeds limit')
    assert query('SELECT boot FROM live.policy;') == ['clock']
    query(copy(stage='dev'), 'Wrong stage or database')
    query(copy(source=str(uuid4())), 'Wrong stage or database')
    query(copy().replace('REPEATABLE READ', 'READ COMMITTED'), 'fresh repeatable read')
    query(copy(token(query(copy(end='ROLLBACK'))[0])), 'no rows')

    # Hold a low-numbered pair of changes open across both a full copy and a delta.
    with Popen(psql, stdin=PIPE, stdout=PIPE, text=True) as slow:
        slow.stdin.write("SET ROLE visitor; BEGIN; SAVEPOINT s; " + attempt +
                         "UPDATE live.attempts SET rush=true; RELEASE s; SELECT 'ready';\n")
        slow.stdin.flush()
        assert select([slow.stdout], [], [], 10)[0]
        assert slow.stdout.readline().strip() == 'ready'
        base, row = query(copy())
        assert row.startswith('policy|') and '"number": 1' in row
        query('UPDATE live.policy SET number=2;')
        middle, first = query(copy(token(base)))
        assert int(first.split('|')[0]) > 0 and '"number": 2' in first
        slow.communicate('COMMIT;\n', timeout=10)
        assert slow.returncode == 0

    lost, one = query(copy(token(middle), 'FETCH 1 FROM records;', 'ROLLBACK'))
    query(copy(token(lost)), 'no rows')
    last, insert, update = query(copy(token(middle), 'FETCH 1 FROM records; FETCH 1 FROM records;'))
    assert one == insert and int(insert.split('|')[0]) < int(update.split('|')[0]) < int(first.split('|')[0])
    assert insert.split('|')[1] == update.split('|')[1]
    assert '"op": "INSERT"' in insert and '"rush": false' in insert
    assert '"op": "UPDATE"' in update and '"rush": true' in update and '"rush": false' in update
    assert len(query(copy(token(last)))) == 1
    query('DELETE FROM live.attempts;')
    _, deletion = query(copy(token(last)))
    assert '"op": "DELETE"' in deletion and '"after": null' in deletion
    query('ALTER TABLE live.policy DISABLE TRIGGER journal_row;')
    query(copy(token(last)), 'Incomplete journal coverage')
    query('ALTER TABLE live.policy ENABLE TRIGGER journal_row;')
    query('UPDATE live.bridge SET name=gen_random_uuid();')
    query(copy(token(last)), 'Wrong stage or database')
    print('Stage journal checks passed')
finally:
    run([*docker, 'stop', '--timeout', '3', container], check=True)

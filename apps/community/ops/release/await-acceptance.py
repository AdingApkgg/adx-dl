#!/usr/bin/env python3
"""Verify the production HTTP entry points under the deployment's host lock."""
import datetime as dt
import json
import os
import pathlib
import re
import stat
import subprocess
import sys
import urllib.request

ORIGIN = 'https://adxc.saop.cc'
ROLES = ('web', 'worker', 'media-worker')


def atomic(path, value):
    path = pathlib.Path(path)
    temp = path.with_name(path.name + '.tmp-' + str(os.getpid()))
    with open(temp, 'x', encoding='utf8') as file:
        file.write(value if isinstance(value, str) else json.dumps(value, indent=2) + '\n')
    os.replace(temp, path)


def context():
    run = os.environ.get('COMMUNITY_RELEASE_ID', '')
    directory = pathlib.Path(os.environ.get('COMMUNITY_RELEASE_DIR', '.'))
    if not re.fullmatch('[a-f0-9]{32}', run) or not directory.is_absolute():
        raise ValueError('FORMAL_RELEASE_CONTEXT_REQUIRED')
    meta = directory.lstat()
    if not stat.S_ISDIR(meta.st_mode) or meta.st_uid != os.getuid() or meta.st_mode & 0o077:
        raise ValueError('RELEASE_DIRECTORY_NOT_OWNED')
    if (directory / '.owner').read_text().strip() != run:
        raise ValueError('RELEASE_DIRECTORY_NOT_OWNED')
    return run, directory


def runtime():
    ids = subprocess.check_output(['docker', 'compose', 'ps', '-q', *ROLES], text=True, timeout=8).split()
    if len(set(ids)) != len(ROLES):
        raise ValueError('THREE_RUNNING_ROLES_REQUIRED')
    return sorted(ids)


def public_response(path):
    url = ORIGIN + path
    request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache', 'User-Agent': 'AstroDX-Release/1'})
    response = urllib.request.urlopen(request, timeout=8)
    if response.status != 200 or response.url != url:
        response.close()
        raise ValueError('PUBLIC_HTTP_ENTRYPOINT_FAILED')
    return response


def smoke():
    with public_response('/') as response:
        if response.headers.get_content_type() != 'text/html':
            raise ValueError('PUBLIC_HOMEPAGE_INVALID')
    with public_response('/api/v1/meta') as response:
        meta = json.loads(response.read(4096))
        if meta.get('name') != 'astrodx-community' or meta.get('apiVersion') != 1:
            raise ValueError('PUBLIC_API_INVALID')


def complete(run, directory, revision):
    state = {'releaseId': run, 'revision': revision}
    try:
        before = runtime()
        smoke()
        if runtime() != before or pathlib.Path('.serving-revision').read_text().strip() != revision:
            raise ValueError('SERVING_RUNTIME_CHANGED')
        proof = {
            **state, 'status': 'complete', 'checks': ['readiness', 'roles', 'homepage', 'api'],
            'completedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
        }
        atomic('.deploy-revision', revision + '\n')
        atomic('.release-status.json', proof)
        atomic(directory / 'complete.json', proof)
    except Exception:
        atomic('.release-status.json', {**state, 'status': 'failed'})
        raise


def main():
    os.umask(0o077)
    run, directory = context()
    mode = sys.argv[1]
    if mode == '--preflight':
        return
    revision = sys.argv[2]
    if not re.fullmatch('[a-f0-9]{7,64}', revision):
        raise ValueError('REVISION_REQUIRED')
    if mode == '--candidate':
        if revision != os.environ.get('COMMUNITY_RELEASE_SOURCE_REVISION'):
            raise ValueError('UPDATE_OPERATOR_TO_TARGET_SOURCE_REVISION')
    elif mode == '--complete':
        complete(run, directory, revision)
    else:
        raise ValueError('UNKNOWN_GATE_ACTION')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        message = str(error)
        reason = message if isinstance(error, ValueError) and re.fullmatch('[A-Z][A-Z0-9_]+', message) else type(error).__name__
        print('RELEASE_GATE_FAILED ' + reason, file=sys.stderr)
        raise SystemExit(1)

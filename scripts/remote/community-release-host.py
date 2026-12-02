# Executed through the existing production SSH connection.
import base64
import hashlib
import json
import os
import pathlib
import re
import shlex
import subprocess

assert os.uname().nodename == 'arch'
os.umask(0o077)
release_id = task['releaseId']
assert re.fullmatch('[a-f0-9]{32}', release_id)
root = pathlib.Path('/home/i/astrodx-community-releases') / release_id
deployment = pathlib.Path('/home/i/astrodx-dash-src/apps/community')
exit_file = root / 'deploy-exit-code'
log = root / 'deploy.log'

def prepare():
    root.mkdir(mode=0o700, parents=True)
    (root / '.owner').write_text(release_id + '\n')

def check_owner():
    assert (root / '.owner').read_text().strip() == release_id and root.stat().st_uid == os.getuid()

if task['action'] == 'prepare':
    prepare()
    print(json.dumps({'prepared': True}))
elif task['action'] == 'launch':
    assert task['mode'] in ('', '--no-pull', '--verify-current')
    assert isinstance(task['buildLocal'], bool)
    assert re.fullmatch('[a-f0-9]{40}', task['baseCommit'])
    if task['mode'] != '--verify-current':
        assert not subprocess.check_output(['git', '-C', str(deployment), 'status',
                                            '--porcelain', '--untracked-files=no'], text=True).strip(), 'PRODUCTION_TRACKED_CHANGES_PRESENT'
    files = task['files']
    assert set(files) == {'apps/community/deploy.sh', 'apps/community/ops/release/await-acceptance.py'}
    digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    assert digest == task['toolsDigest']
    if task['mode'] == '--verify-current' or task['buildLocal']:
        prepare()
    else:
        check_owner()
        for name in ('community-images.tar.gz', 'community-images.sha256'):
            assert (root / name).is_file(), f'MISSING_RELEASE_ARTIFACT {name}'
    for name, encoded in files.items():
        target = root / name
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        target.write_bytes(base64.b64decode(encoded))
        target.chmod(0o700)

    env = {
        'COMMUNITY_DEPLOY_DIR': str(deployment),
        'COMMUNITY_RELEASE_ID': release_id,
        'COMMUNITY_RELEASE_DIR': str(root),
        'COMMUNITY_RELEASE_SOURCE_REVISION': task['baseCommit'],
        'COMMUNITY_BUILD_LOCAL': '1' if task['buildLocal'] else '0',
    }
    if (deployment / '.superpowers/napcat-reuse.compose.yaml').is_file():
        env['COMPOSE_FILE'] = 'compose.yaml:.superpowers/napcat-reuse.compose.yaml'
    # Compose reads the production .env itself without ambient overrides.
    keys = []
    for line in (deployment / '.env').read_text().splitlines():
        if line.strip() and not line.lstrip().startswith('#'):
            key = line.split('=', 1)[0]
            assert re.fullmatch('[A-Z][A-Z0-9_]*', key)
            keys.append(key)

    runner = root / 'run.sh'
    exports = '\n'.join('export ' + key + '=' + shlex.quote(value) for key, value in env.items())
    args = ['bash', str(root / 'apps/community/deploy.sh')]
    if task['mode']:
        args.append(task['mode'])
    exit_tmp = shlex.quote(str(exit_file.with_suffix('.tmp')))
    finish = 'code=$?; printf "%s\\n" "$code" > ' + exit_tmp + '; mv -f ' + exit_tmp + ' ' + shlex.quote(str(exit_file))
    script = (
        '#!/usr/bin/env bash\nset -euo pipefail\numask 077\n'
        'set -a\n[ ! -f /etc/environment ] || . /etc/environment\nset +a\n'
        'export PATH=/usr/local/bin:/usr/bin:/bin:$PATH\n'
        'unset ' + ' '.join(dict.fromkeys([*keys, *env, 'COMPOSE_FILE'])) + '\n' + exports + '\n'
        'trap ' + shlex.quote(finish) + ' EXIT\n'
        'umask 022\n' + shlex.join(args) + ' > ' + shlex.quote(str(log)) + ' 2>&1\n'
    )
    runner.write_text(script)
    runner.chmod(0o700)
    log.touch(mode=0o600)
    subprocess.run(['tmux', 'new-session', '-d', '-s', 'adxc-release-' + release_id, 'bash', str(runner)], check=True)
    print(json.dumps({'started': True}))
elif task['action'] == 'status':
    check_owner()
    proof_path = root / 'complete.json'
    code = int(exit_file.read_text()) if exit_file.exists() else None
    proof = json.loads(proof_path.read_text()) if code == 0 and proof_path.is_file() else None
    print(json.dumps({'releaseId': release_id, 'exitCode': code, 'proof': proof, 'log': str(log)}))
else:
    raise ValueError('UNKNOWN_RELEASE_ACTION')

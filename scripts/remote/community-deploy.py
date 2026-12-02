#!/usr/bin/env python3
"""Deploy the community site and verify the public HTTP endpoints."""
import argparse
import base64
import hashlib
import ipaddress
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
PROD = os.environ.get('ASTRODX_PRODUCTION_HOST', 'i@arch.tailac9c6f.ts.net')
JUMP = os.environ.get('ASTRODX_PRODUCTION_JUMP_HOST', os.environ.get('ASTRODX_BUILD_HOST', 'i@localhost-1.tailac9c6f.ts.net'))
HOST_KEY_ALIAS = os.environ.get('ASTRODX_PRODUCTION_HOST_KEY_ALIAS', '')


def valid_host(target):
    user, sep, host = target.rpartition('@')
    if sep and not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9._-]*', user):
        return False
    if re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', host):
        return True
    try:
        ipaddress.IPv6Address(host)
        return True
    except ValueError:
        return False


def main():
    if not all(valid_host(host) for host in (PROD, JUMP)):
        raise ValueError('INVALID_SSH_HOST')
    if HOST_KEY_ALIAS and not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', HOST_KEY_ALIAS):
        raise ValueError('INVALID_SSH_HOST_KEY_ALIAS')
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--verify-current', action='store_true', help='check the running revision without rebuilding')
    modes.add_argument('--no-pull', action='store_true', help='deploy the explicit production checkout')
    modes.add_argument('--status', metavar='RELEASE_ID', help='look up a release after an SSH disconnect')
    args = parser.parse_args()

    release_id = args.status or secrets.token_hex(16)
    if not re.fullmatch('[a-f0-9]{32}', release_id):
        parser.error('INVALID_RELEASE_ID')
    remote = (ROOT / 'scripts/remote/community-release-host.py').read_text()
    ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=25', '-o', 'ServerAliveInterval=10',
           '-o', 'ServerAliveCountMax=2', '-J', JUMP]
    if HOST_KEY_ALIAS:
        ssh.extend(['-o', 'HostKeyAlias=' + HOST_KEY_ALIAS])
    ssh.extend([PROD, 'python3 -u -'])

    def call(action, **fields):
        task = {'releaseId': release_id, 'action': action, **fields}
        program = 'import json\ntask=json.loads(' + repr(json.dumps(task)) + ')\n' + remote
        output = subprocess.run(ssh, input=program, text=True, stdout=subprocess.PIPE, timeout=55, check=True)
        return json.loads(output.stdout.splitlines()[-1])

    if args.status:
        print(json.dumps(call('status')))
        return

    if not args.verify_current and subprocess.check_output(
        ['git', 'status', '--porcelain', '--untracked-files=no'], cwd=ROOT, text=True
    ).strip():
        raise RuntimeError('COMMIT_OPERATOR_CHANGES_BEFORE_DEPLOYMENT')
    files = {name: base64.b64encode((ROOT / name).read_bytes()).decode()
             for name in ('apps/community/deploy.sh', 'apps/community/ops/release/await-acceptance.py')}
    digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    mode = '--verify-current' if args.verify_current else '--no-pull' if args.no_pull else ''
    print('RELEASE_ID ' + release_id, flush=True)
    call('launch', files=files, toolsDigest=digest, baseCommit=revision, mode=mode)
    deadline = time.monotonic() + 3000
    while time.monotonic() < deadline:
        state = call('status')
        if state['exitCode'] is not None:
            proof = state['proof']
            if state['exitCode'] != 0 or not proof or proof['releaseId'] != release_id or proof['status'] != 'complete':
                raise RuntimeError('DEPLOYMENT_FAILED ' + state['log'])
            print('RELEASE_COMPLETE ' + json.dumps(proof), flush=True)
            return
        time.sleep(12)
    raise RuntimeError('DEPLOYMENT_STILL_RUNNING ' + release_id)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as error:
        print('RELEASE_NOT_COMPLETE ' + str(error), file=sys.stderr)
        raise SystemExit(1)

#!/usr/bin/env python3
"""Deploy the community site and verify the public HTTP endpoints."""
import argparse
import base64
import hashlib
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
REPO = 'AdingApkgg/adx-dl'
RELEASES = '/home/i/astrodx-community-releases'
PROD = os.environ.get('ASTRODX_PRODUCTION_HOST', 'i@arch.tailac9c6f.ts.net')
JUMP = os.environ.get('ASTRODX_PRODUCTION_JUMP_HOST', os.environ.get('ASTRODX_BUILD_HOST', 'i@localhost-1.tailac9c6f.ts.net'))
if not all(re.fullmatch(r'[A-Za-z0-9.@_-]+', host) and not host.startswith('-') for host in (PROD, JUMP)):
    raise SystemExit('INVALID_SSH_HOST')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--verify-current', action='store_true', help='check the running revision without rebuilding')
    modes.add_argument('--no-pull', action='store_true', help='deploy the explicit production checkout')
    modes.add_argument('--status', metavar='RELEASE_ID', help='look up a release after an SSH disconnect')
    parser.add_argument('--build-local', action='store_true', help='explicitly build on production for recovery')
    args = parser.parse_args()
    if args.build_local and (args.verify_current or args.status):
        parser.error('--build-local requires a deployment')

    release_id = args.status or secrets.token_hex(16)
    if not re.fullmatch('[a-f0-9]{32}', release_id):
        parser.error('INVALID_RELEASE_ID')
    remote = (ROOT / 'scripts/remote/community-release-host.py').read_text()
    ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', '-o', 'ServerAliveInterval=10',
           '-o', 'ServerAliveCountMax=2', '-J', JUMP]

    def call(action, **fields):
        task = {'releaseId': release_id, 'action': action, **fields}
        program = 'import json\ntask=json.loads(' + repr(json.dumps(task)) + ')\n' + remote
        output = subprocess.run([*ssh, PROD, 'python3 -u -'], input=program, text=True,
                                stdout=subprocess.PIPE, timeout=30, check=True)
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
    if not args.verify_current and not args.build_local:
        gh = ['gh', 'run']
        runs = json.loads(subprocess.check_output([
            *gh, 'list', '--repo', REPO, '--workflow', 'community-check.yml', '--branch', 'main',
            '--commit', revision, '--status', 'success', '--json', 'databaseId,event',
        ], text=True, timeout=30))
        run = next((run for run in runs if run['event'] in ('push', 'workflow_dispatch')), None)
        if not run:
            raise RuntimeError('NO_SUCCESSFUL_MAIN_IMAGE_BUILD ' + revision)
        with tempfile.TemporaryDirectory(prefix='astrodx-community-images-') as directory:
            print(f'DOWNLOADING_CI_IMAGES {revision} run={run["databaseId"]}', flush=True)
            subprocess.run([
                *gh, 'download', str(run['databaseId']), '--repo', REPO, '--name',
                'community-images-' + revision, '--dir', directory,
            ], timeout=600, check=True)
            call('prepare')
            print('TRANSFERRING_CI_IMAGES', flush=True)
            subprocess.run([
                'rsync', '-e', ' '.join(ssh),
                *[str(pathlib.Path(directory) / name)
                  for name in ('community-images.tar.gz', 'community-images.sha256')],
                f'{PROD}:{RELEASES}/{release_id}/',
            ], timeout=600, check=True)
    call('launch', files=files, toolsDigest=digest, baseCommit=revision, mode=mode, buildLocal=args.build_local)
    deadline = time.monotonic() + 1800
    while time.monotonic() < deadline:
        state = call('status')
        if state['exitCode'] is not None:
            proof = state['proof']
            if state['exitCode'] != 0 or not proof or proof['releaseId'] != release_id or proof['status'] != 'complete':
                raise RuntimeError('DEPLOYMENT_FAILED ' + state['log'])
            print('RELEASE_COMPLETE ' + json.dumps(proof), flush=True)
            return
        time.sleep(5)
    raise RuntimeError('DEPLOYMENT_STILL_RUNNING ' + release_id)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as error:
        print('RELEASE_NOT_COMPLETE ' + str(error), file=sys.stderr)
        raise SystemExit(1)

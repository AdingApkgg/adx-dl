import importlib.util
import json
import os
import pathlib
import tempfile
import unittest
from unittest.mock import patch

SOURCE = pathlib.Path(__file__).resolve().parents[2] / 'ops/release/await-acceptance.py'
spec = importlib.util.spec_from_file_location('release_gate', SOURCE)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        previous = pathlib.Path.cwd()
        os.chdir(workspace.name)
        self.addCleanup(os.chdir, previous)
        self.directory = pathlib.Path(workspace.name) / 'run'
        self.directory.mkdir()
        self.revision = 'b' * 40
        pathlib.Path('.serving-revision').write_text(self.revision + '\n')
        pathlib.Path('.deploy-revision').write_text('a' * 40 + '\n')

    @patch.object(gate, 'runtime', return_value=['1', '2', '3'])
    @patch.object(gate, 'smoke')
    def test_healthy_release_writes_completion(self, smoke, runtime):
        gate.complete('release', self.directory, self.revision)
        smoke.assert_called_once()
        self.assertEqual(runtime.call_count, 2)
        self.assertEqual(pathlib.Path('.deploy-revision').read_text().strip(), self.revision)
        proof = json.loads((self.directory / 'complete.json').read_text())
        self.assertEqual(proof['status'], 'complete')
        self.assertIn('api', proof['checks'])

    @patch.object(gate, 'runtime', return_value=['1', '2', '3'])
    @patch.object(gate, 'smoke', side_effect=ValueError('PUBLIC_API_INVALID'))
    def test_failure_preserves_last_good_release(self, _smoke, _runtime):
        with self.assertRaisesRegex(ValueError, 'PUBLIC_API_INVALID'):
            gate.complete('release', self.directory, self.revision)
        self.assertEqual(pathlib.Path('.deploy-revision').read_text().strip(), 'a' * 40)
        self.assertFalse((self.directory / 'complete.json').exists())
        self.assertEqual(json.loads(pathlib.Path('.release-status.json').read_text())['status'], 'failed')

    @patch.object(gate, 'runtime', side_effect=[['1', '2', '3'], ['1', '2', '4']])
    @patch.object(gate, 'smoke')
    def test_changed_runtime_cannot_complete(self, _smoke, _runtime):
        with self.assertRaisesRegex(ValueError, 'SERVING_RUNTIME_CHANGED'):
            gate.complete('release', self.directory, self.revision)
        self.assertFalse((self.directory / 'complete.json').exists())


if __name__ == '__main__':
    unittest.main()

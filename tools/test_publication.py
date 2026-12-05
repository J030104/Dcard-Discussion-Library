"""Regression checks for stopping at a local result or an older deployment."""
import copy
from pathlib import Path
import tempfile
import unittest

from check_publication import bundle_fingerprint, verify_publication


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.bundle = Path(self.temp.name)
        (self.bundle / 'index.html').write_text('<p>reader</p>', encoding='utf-8')
        (self.bundle / 'e').mkdir()
        (self.bundle / 'e' / 'topic.json').write_text('{"text":"new essence"}', encoding='utf-8')
        self.receipt = {'status': 'succeeded', 'type': 'publish',
                        'project_id': 'test-site', 'version_id': 'version-2',
                        'id': 'deployment-2', 'url': 'https://example.test',
                        'source_commit_sha': 'a' * 40,
                        'bundle_sha256': bundle_fingerprint(self.bundle)}

    def test_matching_success(self):
        result = verify_publication(self.bundle, self.receipt, 'test-site')
        self.assertEqual(result['deployment_id'], 'deployment-2')

    def test_local_or_source_success_is_not_deployed(self):
        for state in ('local_complete', 'source_pushed', 'pending', 'building', 'failed'):
            with self.subTest(state=state), self.assertRaises(ValueError):
                verify_publication(self.bundle, {**self.receipt, 'status': state})

    def test_saved_version_is_not_deployed(self):
        with self.assertRaises(ValueError):
            verify_publication(self.bundle, {**self.receipt, 'type': 'save'})

    def test_old_success_does_not_cover_new_essence(self):
        (self.bundle / 'e' / 'topic.json').write_text('{"text":"changed"}', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '本輪封裝'):
            verify_publication(self.bundle, self.receipt)

    def test_old_receipt_without_fingerprint_fails(self):
        receipt = copy.deepcopy(self.receipt)
        receipt.pop('bundle_sha256')
        with self.assertRaisesRegex(ValueError, '舊部署回執'):
            verify_publication(self.bundle, receipt)

    def test_wrong_site_fails(self):
        with self.assertRaisesRegex(ValueError, '不同 project_id'):
            verify_publication(self.bundle, self.receipt, 'another-site')

    def test_missing_provider_evidence_fails(self):
        for key in ('version_id', 'id', 'url', 'source_commit_sha'):
            receipt = copy.deepcopy(self.receipt)
            receipt.pop(key)
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify_publication(self.bundle, receipt)

    def test_fingerprint_covers_paths_and_binary_content(self):
        initial = bundle_fingerprint(self.bundle)
        binary = self.bundle / 'asset.bin'
        binary.write_bytes(b'\x00\xff')
        self.assertNotEqual(initial, bundle_fingerprint(self.bundle))
        changed = bundle_fingerprint(self.bundle)
        binary.rename(self.bundle / 'renamed.bin')
        self.assertNotEqual(changed, bundle_fingerprint(self.bundle))


if __name__ == '__main__':
    unittest.main()

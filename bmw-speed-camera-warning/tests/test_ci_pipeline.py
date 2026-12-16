import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ci_pipeline', ROOT / 'tools/ci_pipeline.py')
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)
store_spec = importlib.util.spec_from_file_location('build_store_catalog', ROOT / 'tools/build_store_catalog.py')
store = importlib.util.module_from_spec(store_spec)
store_spec.loader.exec_module(store)


class StoreNotes(unittest.TestCase):
    def setUp(self):
        self.version = json.loads((ROOT / 'apps' / store.APP_ID / 'app.json').read_text('utf8'))['version']
        self.notes = json.loads((ROOT / 'MGU_STORE_NOTES.json').read_text('utf8'))

    def test_release_copy(self):
        texts = store.store_texts(self.version, self.notes)
        self.assertEqual(set(texts), {'ru', 'en', 'de'})
        self.assertEqual(len({self.notes[lang].strip() for lang in texts}), 3)
        for lang, entry in texts.items():
            lines = entry['description'].splitlines()
            self.assertIn(self.version, lines[0])
            self.assertIn(self.notes[lang].strip(), entry['description'])
            for source in ('cauliflowermossgrape/idrive7-apps', 'robertnisipeanu/idrive-apps', 'robertnisipeanu/mgu-store'):
                self.assertIn(source, lines[-1])

    def test_stale_or_incomplete_notes_fail(self):
        with self.assertRaisesRegex(ValueError, 'MGU_STORE_NOTES'):
            store.store_texts('0.0.0', self.notes)
        for lang in ('ru', 'en', 'de'):
            for value in (None, '   ', 123, '\U0001f600' * 480):
                with self.subTest(lang=lang, value=value), self.assertRaisesRegex(ValueError, lang):
                    store.store_texts(self.version, dict(self.notes, **{lang: value}))


class PipelineSafety(unittest.TestCase):
    def test_corrupt_cache_fails_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            raw = b'expected input'
            item = {'bytes': len(raw), 'sha256': ci.digest(raw), 'url': 'https://github.com/skalitov-bit/unused'}
            (Path(folder) / item['sha256']).write_bytes(b'corrupt')
            with self.assertRaisesRegex(ValueError, 'SHA-256'):
                ci.cached(item, Path(folder))

    def test_hydration_cannot_replace_source(self):
        for path in ('../../README.md', '/tmp/app.js', 'apps/aurelm_speed_camera_warning/main.js',
                     'apps/aurelm_speed_camera_warning/app.json', 'C:\\temp\\file'):
            with self.assertRaises(ValueError):
                ci.resource_target(path)
        ci.resource_target('apps/aurelm_speed_camera_warning/hybrid-records-v1.bin')

    def test_input_lock_matches_versions(self):
        lock = json.loads(ci.LOCK.read_text('utf8'))
        app = json.loads((ci.APP / 'app.json').read_text('utf8'))
        voice = json.loads((ROOT / 'native/bmwcaminfo-voice/component.json').read_text('utf8'))
        self.assertEqual(lock['appVersion'], app['version'])
        self.assertEqual(lock['voiceVersion'], voice['version'])
        for item in [lock['source'], lock['voice'], lock['referenceApp']] + lock['resources']:
            self.assertEqual(len(item['sha256']), 64)
            self.assertGreater(item['bytes'], 0)

    def test_workflow_cannot_publish_or_regenerate(self):
        text = (ROOT.parent / '.github/workflows/speed-camera-release.yml').read_text('utf8')
        self.assertIn('contents: read', text)
        for forbidden in ('contents: write', 'gh release', '--clobber', 'edge-tts', 'gTTS',
                          'import_city_roads.py', 'import_mapcam.py', 'import_road_zones.py',
                          'schedule:', 'secrets.'):
            self.assertNotIn(forbidden, text)
        self.assertIn('ci_pipeline.py maps', text)
        self.assertIn('ci_pipeline.py build', text)


if __name__ == '__main__':
    unittest.main()

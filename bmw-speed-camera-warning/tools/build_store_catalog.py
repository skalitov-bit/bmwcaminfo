#!/usr/bin/env python3
"""Build MGU Store schema-2 catalogs from the actual release artifacts.

Publish artifacts first, then catalog.json in a GitHub release tagged catalog.
No firmware hooks, installer EXE, keys, or credentials are required.
"""
import argparse
import hashlib
import json
import re
import shutil
import tarfile
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
APP_ID = 'aurelm_speed_camera_warning'
VOICE_ID = 'bmwcaminfo-voice'
CLUSTER_ID = 'speedcam-cluster'
# External store tools. The app speaks cluster-render v1 and reads uplink leases.
SERVICE_REQUIREMENTS = {'cluster-render': '0.5.7', 'mgu-uplink': '0.7.11'}
STORE_COPY = {
    'ru': ('Что нового в {version}',
           'SpeedCAM предупреждает о камерах голосом, на HUD и приборной панели.',
           'Источники для установки: {sources}. Магазин установит недостающие сервисы автоматически.'),
    'en': ('What’s new in {version}',
           'SpeedCAM provides voice, HUD and instrument cluster camera alerts.',
           'Required sources: {sources}. The Store installs missing services automatically.'),
    'de': ('Neu in {version}',
           'SpeedCAM warnt per Sprachausgabe, im HUD und im Kombiinstrument vor Blitzern.',
           'Erforderliche Quellen: {sources}. Der Store installiert fehlende Dienste automatisch.'),
}


def store_texts(version, notes):
    if not isinstance(notes, dict) or notes.get('version') != version:
        raise ValueError('Update MGU_STORE_NOTES.json for SpeedCAM ' + version)
    texts = {}
    for lang, (heading, intro, install) in STORE_COPY.items():
        changes = notes.get(lang)
        if not isinstance(changes, str) or not changes.strip():
            raise ValueError('Missing MGU Store release notes: ' + lang)
        description = '\n'.join((heading.format(version=version), changes.strip(), intro,
                                 install.format(sources='cauliflowermossgrape/idrive7-apps, robertnisipeanu/idrive-apps, robertnisipeanu/mgu-store')))
        # MGU Store slices JavaScript strings at 1000 UTF-16 code units.
        if len(description.encode('utf-16-le')) > 2000:
            raise ValueError('MGU Store description exceeds 1000 characters: ' + lang)
        texts[lang] = {'description': description}
    return texts


def read_json_member(file, member):
    with tarfile.open(file, 'r:gz') as archive:
        entries = [m for m in archive.getmembers() if m.name == member]
        if len(entries) != 1 or not entries[0].isfile():
            raise ValueError('Missing/duplicate manifest: ' + member)
        return json.load(archive.extractfile(entries[0]))


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def build(artifacts, out, repo='skalitov-bit/bmwcaminfo'):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repo):
        raise ValueError('Expected GitHub owner/repository')
    app = json.loads((ROOT / 'apps' / APP_ID / 'app.json').read_text(encoding='utf-8'))
    voice = json.loads((ROOT / 'native' / VOICE_ID / 'component.json').read_text(encoding='utf-8'))
    from pack_voice import pack_component
    cluster_root = ROOT / 'native' / CLUSTER_ID
    cluster = json.loads((cluster_root / 'component.json').read_text(encoding='utf-8'))
    if cluster['id'] != CLUSTER_ID or cluster['kind'] != 'tool':
        raise ValueError('Invalid cluster component')
    clusterfile = pack_component(artifacts, cluster_root, cluster)
    appfile = artifacts / (APP_ID + '@' + app['version'] + '.tgz')
    voicefile = artifacts / (VOICE_ID + '@' + voice['version'] + '.tgz')
    graphics = json.loads((ROOT / 'tools' / 'renderer-dependency.json').read_text(encoding='utf-8'))
    # External components belong to their original source. Never republish their
    # catalog entries or packages under SpeedCAM, including in the USB copy.
    pkg = read_json_member(appfile, 'package/package.json')
    svc = read_json_member(voicefile, 'component.json')
    if (pkg['name'], pkg['version']) != (APP_ID, app['version']):
        raise ValueError('Application package does not match source')
    if (svc['id'], svc['kind'], svc['version']) != (VOICE_ID, 'tool', voice['version']):
        raise ValueError('Voice package does not match source')
    if pkg.get('mguInternet') is not True:
        raise ValueError('SpeedCAM requires mguInternet=true for mgu-uplink')
    if svc.get('requires') != voice.get('requires'):
        raise ValueError('Voice artifact is missing its installer requirements; rebuild it')
    tag = APP_ID + '@' + app['version']
    base = 'https://github.com/' + repo + '/releases/download/' + quote(tag, safe='') + '/'
    def entry(file, id, version, kind, title, description, requires, optional=False):
        return dict(id=id, kind=kind, version=version, title=title,
                    description=description, author='skalitov-bit',
                    artifact=dict(name=file.name, size=file.stat().st_size,
                                  sha256=digest(file), url=base + quote(file.name, safe='')),
                    requires=requires, optional=optional, uninstallable=True, mguHmi=['ID7'])
    notes = json.loads((ROOT / 'MGU_STORE_NOTES.json').read_text(encoding='utf-8'))
    texts = store_texts(pkg['version'], notes)
    rows = [
        entry(appfile, APP_ID, app['version'], 'app', 'SpeedCAM',
              texts['en']['description'],
              {**graphics['requires'], **SERVICE_REQUIREMENTS, VOICE_ID: voice['version'], CLUSTER_ID: cluster['version']}),
        entry(voicefile, VOICE_ID, voice['version'], 'tool', voice['title'],
              'Голосовые уведомления и бипер SpeedCAM. Устанавливается магазином вместе с приложением.',
              voice.get('requires', {}), True),
        entry(clusterfile, CLUSTER_ID, cluster['version'], 'tool', cluster['title'],
              cluster['description'], cluster['requires']),

    ]
    rows[0]['texts'] = texts
    # Store uses the manifest title to adopt a tool whose old source disappeared.
    # Keep that stable identifier; localize only the displayed title.
    rows[1]['description'] = 'SpeedCAM voice alerts in Russian, English and German, plus the beeper. Installed automatically with SpeedCAM.'
    rows[1]['texts'] = {
        'ru': {'title': 'SpeedCAM — звуковой сервис',
               'description': 'Голосовые предупреждения на русском, английском и немецком языках и бипер. Устанавливается автоматически вместе со SpeedCAM.'},
        'en': {'title': 'SpeedCAM audio service', 'description': rows[1]['description']},
        'de': {'title': 'SpeedCAM-Audiodienst',
               'description': 'Sprachwarnungen auf Deutsch, Englisch und Russisch sowie Signaltöne. Wird automatisch zusammen mit SpeedCAM installiert.'},
    }
    rows[2]['texts'] = {
        'ru': {'description': 'Управляет слотами 0x105 и 0x103 приборки без вытеснения штатного содержимого BMW.'},
        'en': {'description': cluster['description']},
        'de': {'description': 'Steuert die Slots 0x105 und 0x103 im Kombiinstrument, ohne BMW-Inhalte zu verdrängen.'},
    }
    icon = ROOT / 'apps' / APP_ID / 'icon.png'
    if not icon.is_file() or icon.stat().st_size > 128 * 1024 or icon.read_bytes()[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Store icon must be a PNG of at most 128 KiB')
    rows[0].update(icon='SpeedCAM.png', iconSha256=digest(icon))
    out.mkdir(parents=True, exist_ok=True)
    # Keep third-party packages out of the USB copy, including stale builds.
    usb = out / 'usb' / 'mgu-repo' / 'speedcam'
    external_ids = {'mgu-render', *graphics['requires'], *SERVICE_REQUIREMENTS}
    if usb.exists() and any(p.name.split('@')[0] in external_ids for p in usb.glob('*.tgz')):
        raise ValueError('External package in USB output; use a fresh output folder')
    shutil.copyfile(icon, out / 'SpeedCAM.png')
    catalog = dict(schema=2, components=rows)
    (out / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    # USB is an offline copy of the same source, so later online updates keep their origin.
    usb.mkdir(parents=True, exist_ok=True)
    local = json.loads(json.dumps(catalog))
    for row, file in zip(local['components'], (appfile, voicefile, clusterfile)):
        row['artifact']['url'] = file.name
        shutil.copyfile(file, usb / file.name)
    shutil.copyfile(icon, usb / 'SpeedCAM.png')
    (usb / 'catalog.json').write_text(json.dumps(local, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (usb / 'mgu-copy.json').write_text(json.dumps({'copyOf': 'github:' + repo}) + '\n', encoding='utf-8')
    shutil.copyfile(ROOT / 'MGU_STORE_RU.txt', out / 'INSTALL_RU.txt')
    shutil.copyfile(ROOT / 'MGU_STORE_RU.txt', usb / 'INSTALL_RU.txt')
    return catalog


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--repo', default='skalitov-bit/bmwcaminfo')
    args = parser.parse_args()
    catalog = build(args.artifacts, args.out, args.repo)
    print(json.dumps({'catalog': str(args.out / 'catalog.json'),
                      'components': [(c['id'], c['version']) for c in catalog['components']]}, ensure_ascii=False))

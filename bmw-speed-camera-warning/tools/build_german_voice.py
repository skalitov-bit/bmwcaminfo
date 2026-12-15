"""Package German speech from de-DE-KatjaNeural MP3s named after phrases-de.json keys.

Offline build only. Requires ffmpeg and mutagen. Existing languages are preserved.
"""
import argparse
import array
import hashlib
import json
import math
import subprocess
from pathlib import Path

from mutagen.mp4 import MP4

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent / 'native/bmwcaminfo-voice'


def build(originals, ffmpeg):
    def run(*args):
        return subprocess.check_output([ffmpeg, '-nostdin', '-v', 'error', '-y', *args])

    def decode(path):
        return run('-i', path, '-ac', '1', '-ar', '24000', '-f', 's16le', '-')

    def rms(data):
        values = array.array('h', data)
        return math.sqrt(sum(x * x for x in values) / len(values))

    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    names = ['audio-manifest', 'pcm-manifest', 'volume-manifest', 'component']
    audio, pcm, volume, component = docs = [
        json.loads((ROOT / (name + '.json')).read_text('utf8')) for name in names]
    phrases = json.loads((TOOLS / 'phrases-de.json').read_text('utf8'))
    if {k + '.m4a' for k in phrases} != {k[3:] for k in audio if k.startswith('en-')}:
        raise ValueError('German and English speech lists differ')
    files = []
    for key, phrase in phrases.items():
        name = 'de-' + key + '.m4a'
        source = ROOT / 'audio' / name
        run('-i', originals / (key + '.mp3'), '-map_metadata', '-1', '-af',
            'loudnorm=I=-16:TP=-2:LRA=7', '-ac', '1', '-ar', '24000', '-c:a', 'aac',
            '-b:a', '128k', source)
        data = decode(source)
        peak = max(abs(x) for x in array.array('h', data)) / 32768
        if not (0.25 < peak < 1 and 24000 < len(data) < 48000 * 10):
            raise ValueError((name, peak, len(data)))
        audio[name] = dict(text=phrase, provider='Microsoft Edge TTS', voiceId='de-DE-KatjaNeural',
                           durationSeconds=MP4(source).info.length, sha256=digest(source))
        raw = 'pcm/de-' + key + '.pcm'
        (ROOT / raw).write_bytes(data)
        pcm[raw] = dict(sha256=digest(ROOT / raw), durationSeconds=len(data) / 48000, peak=peak)
        files.extend(['audio/' + name, raw])
        original = rms(data)
        for level in range(10, 100, 10):
            path = 'audio/volume-' + str(level) + '/' + name
            run('-i', source, '-map_metadata', '-1', '-af', 'volume=' + str(level / 100),
                '-c:a', 'aac', '-b:a', '128k', ROOT / path)
            ratio = rms(decode(ROOT / path)) / original
            if abs(ratio - level / 100) >= .025:
                raise ValueError((path, ratio))
            volume[path] = dict(volume=level, source=name, rmsRatio=round(ratio, 5),
                                sha256=digest(ROOT / path))
            files.append(path)
    test = 'diagnostics/de-both.m4a'
    run('-i', ROOT / 'audio/de-strelka.m4a', '-i', ROOT / 'diagnostics/beeper.m4a',
        '-filter_complex', '[0:a]adelay=400:all=1[v];[v][1:a]amix=inputs=2:duration=longest:weights=1 0.6:dropout_transition=0',
        '-ac', '1', '-ar', '24000', '-c:a', 'aac', '-b:a', '128k', ROOT / test)
    files.append(test)
    known = {row['path'] for row in component['files']}
    component['files'].extend({'path': f, 'from': f, 'mode': '0644'} for f in files if f not in known)
    for name, doc in zip(names, docs):
        (ROOT / (name + '.json')).write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', 'utf8')
    print(len(files), 'German assets verified')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('originals', type=Path)
    parser.add_argument('--ffmpeg', default='ffmpeg')
    args = parser.parse_args()
    build(args.originals, args.ffmpeg)

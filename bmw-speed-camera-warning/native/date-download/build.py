"""Rebuild the packaged ID7 TLS client from this directory. Go 1.27.5, standard library only."""
import gzip, hashlib, json, os, subprocess, sys, tempfile
from pathlib import Path
src = Path(__file__).resolve().parent
dest = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else src.parents[1] / ('source/javascript' if (src.parents[1]/'source/javascript').is_dir() else 'apps/aurelm_speed_camera_warning')
with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp)/'date-client'
    env = dict(os.environ, GOOS='linux', GOARCH='amd64', GOAMD64='v1', CGO_ENABLED='0', GOTOOLCHAIN='local')
    subprocess.run(['go','build','-buildvcs=false','-trimpath','-ldflags','-s -w','-o',str(out),'main.go'], env=env,cwd=src,check=True)
    data = out.read_bytes()
assert data[:4] == b'\x7fELF' and data[18:20]==b'>\0'
meta = {'sha256':hashlib.sha256(data).hexdigest(),
        'goLicense':(src/'GO-LICENSE.txt').read_text('utf8'),
        'trustStore':'Node.js tls.rootCertificates snapshot, Mozilla CA list, https://www.mozilla.org/MPL/2.0/'}
(dest/'date-client.json').write_bytes((json.dumps(meta,indent=2)+'\n').encode())
(dest/'date-client.bin').write_bytes(gzip.compress(data,compresslevel=9,mtime=0))
print(meta['sha256'], (dest/'date-client.bin').stat().st_size)

#!/usr/bin/env python3
"""Build updated MGU/TGZ on Windows or Linux, reusing the pinned 0.7.57 runtime/fonts.

No BMW SDK or vehicle access is required for packaging. This is not an on-car test.
"""
import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path, PurePosixPath
import sys
import tarfile
import tempfile
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
APP=ROOT/'apps/aurelm_speed_camera_warning'

def build(out, cache):
    cache.mkdir(parents=True,exist_ok=True)
    inputs=json.loads((ROOT/'tools/build-inputs.json').read_text(encoding='utf-8'))
    for item in inputs['inputs']:
        p=cache/item['name']
        if not p.exists():
            req=urllib.request.Request(item['url'],headers={'User-Agent':'BMWCamInfo-local-build/0.9.3'})
            raw=urllib.request.urlopen(req,timeout=60).read()
            if hashlib.sha256(raw).hexdigest()!=item['sha256']:raise ValueError('Download hash mismatch: '+item['name'])
            p.write_bytes(raw)
        if hashlib.sha256(p.read_bytes()).hexdigest()!=item['sha256']:raise ValueError('Cache hash mismatch: '+item['name'])
    spec=importlib.util.spec_from_file_location('pinned_mgu_builder',cache/'build.py')
    builder=importlib.util.module_from_spec(spec)
    sys.path.insert(0,str(cache))
    spec.loader.exec_module(builder)
    hybrid=(APP/'hybrid-manifest-v1.json').exists()
    if not hybrid:
        from pack_camera_catalog import pack
        pack(ROOT)
    app=json.loads((APP/'app.json').read_text(encoding='utf-8'))
    db=json.loads((APP/('hybrid-manifest-v1.json' if hybrid else 'camera-db.json')).read_text(encoding='utf-8'))
    if db.get('datasetId')!=('hybrid-rus-v1' if hybrid else 'mapcam-rus-v2') or db.get('warningSchemaVersion')!=1:
        raise ValueError('Import a compatible MapCam database before building')
    if hybrid:
        for key in ('records','index'):
            raw=(APP/db[key]['file']).read_bytes()
            if len(raw)!=db[key]['bytes'] or hashlib.sha256(raw).hexdigest()!=db[key]['sha256']:raise ValueError('Hybrid catalog checksum mismatch')
    xml,ui,strings,state_ids=builder.build_ui(app)
    from responsive_layout import patch_layout
    xml=patch_layout(xml,ui,app)
    from notification_layout import add_notification_layout
    xml=add_notification_layout(xml,ui)
    builder.unicode_resources(ui,strings)
    # Native ID7 title cell references the same string table in both packages.
    pages=json.loads((APP/'page-titles.json').read_text(encoding='utf-8'))
    for key,(ru,en,de) in pages.items():
        for lang,text in [('RU',ru),('EN',en),('DE',de)]:
            strings[f'SID_SPEEDCAM_PAGE_{key}_{lang}']='SpeedCAM — '+text
    if len(strings)>1024: raise ValueError('RHMI string limit exceeded')
    blobs={};modes={}
    with tarfile.open(cache/'upstream.mgu','r:gz') as t:
        for m in t.getmembers():
            p=PurePosixPath(m.name)
            if p.is_absolute() or '..' in p.parts or m.issym() or m.islnk():raise ValueError('Unsafe runtime template')
            if m.isfile():blobs[m.name]=t.extractfile(m).read();modes[m.name]=m.mode
    def put_json(name,value):blobs[name]=json.dumps(value,ensure_ascii=False,indent=1).encode('utf-8')
    pkg=json.loads(blobs['source/package.json'])
    pkg.update(version=app['version'],description=app['description'],productName=app['title'])
    start_type=app.get('mguAppStartType','manually')
    if start_type not in ('autostart','lum','manually'):
        raise ValueError('Invalid mguAppStartType')
    pkg['mguAppStartType']=start_type
    pkg['oapAppSettings'].update(maxDiskUsage=app['maxDiskUsage'],memoryThresholdKB=app['memoryKB'])
    put_json('source/package.json',pkg)
    meta=json.loads(blobs['meta.json']);meta.update(version=app['version'],title=app['title'])
    # Preserve the pinned platform/GPS permissions; add only declared signals.
    signal_manifest=builder.manifest_for(json.loads(json.dumps(app)))
    manifest=json.loads(blobs['source/manifest.json'])
    for iface, fields in app.get('signals',{}).items():
        manifest['proxies'][iface]=signal_manifest['proxies'][iface]
        if isinstance(fields,dict) and fields.get('_optional'):
            meta.setdefault('optional',{})[iface]=fields['_optional']
    put_json('source/manifest.json',manifest)
    put_json('meta.json',meta)
    lock=json.loads(blobs['source/npm-shrinkwrap.json']);lock['version']=app['version'];put_json('source/npm-shrinkwrap.json',lock)
    legacy_files={'camera-db.json','camera-records-v1.jsonl','camera-index-v1.json','camera-manifest-v1.json'}
    if hybrid:
        for filename in legacy_files:blobs.pop('source/javascript/'+filename,None)
    for p in APP.iterdir():
        if p.name in ('radar-widget.js','map-widget.js','navigation-widget.js','widget-layout.js','widget-probe.js'):continue
        if p.is_file() and p.suffix in ('.js','.json','.jsonl','.bin') and p.name not in ('app.json','camera-db.json') and not (hybrid and p.name in legacy_files):
            blobs['source/javascript/'+('app.js' if p.name=='main.js' else p.name)]=p.read_bytes()
    blobs.pop('source/javascript/camera-db.json',None)
    # Replace the template launcher icon with this application's own artwork.
    icon_path=APP/'icon.png'
    if icon_path.exists():
        icon_name=app['id']+'_icon.png'
        icon_data=icon_path.read_bytes()
        for location in ('rhmiData/resources/', 'source/rhmiData/variantGroups/Common/images/'):
            blobs[location+icon_name]=icon_data
    from native_header import patch_display
    blobs['source/javascript/kit/display.js']=patch_display(blobs['source/javascript/kit/display.js'])
    import render_recovery
    blobs['source/javascript/kit/display.js']=render_recovery.patch_display(blobs['source/javascript/kit/display.js'])
    blobs['source/javascript/kit/renderd.js']=render_recovery.patch_renderd(blobs['source/javascript/kit/renderd.js'])
    blobs['source/javascript/kit/mgu.js']=render_recovery.patch_mgu(blobs['source/javascript/kit/mgu.js'])
    import lifecycle_recovery
    blobs['source/javascript/kit/mgu.js']=lifecycle_recovery.patch_mgu(blobs['source/javascript/kit/mgu.js'])
    import navigation_widget
    blobs['source/javascript/kit/mgu.js']=navigation_widget.patch_mgu(blobs['source/javascript/kit/mgu.js'])
    blobs['source/javascript/speedcam-main.js']=blobs['source/javascript/app.js']
    blobs['source/javascript/app.js']=(ROOT/'tools/supervised-entry.js').read_bytes()
    import responsive_layout
    blobs['source/javascript/kit/display.js']=responsive_layout.patch_display(blobs['source/javascript/kit/display.js'])
    blobs['source/javascript/kit/responsive-display.js']=(ROOT/'tools/responsive-display.js').read_bytes()
    blobs['source/javascript/kit/controller-recovery.js']=(ROOT/'tools/controller-recovery.js').read_bytes()
    blobs['source/javascript/kit/canvas-performance.js']=(ROOT/'tools/canvas-performance.js').read_bytes()
    blobs['source/javascript/kit/canvas.js']+=b"\nrequire('./canvas-performance').install(Canvas);\n"
    # Apply the verified Direct 30 and road cache changes to the pinned SDK.
    for module, patch in json.loads((ROOT/'tools/direct-render.json').read_bytes()).items():
        key='source/javascript/kit/'+module
        if hashlib.sha256(blobs[key]).hexdigest()!=patch['base']:
            raise ValueError('Unexpected SDK module: '+module)
        lines=blobs[key].decode('utf-8').splitlines(True)
        for start,end,text in reversed(patch['edits']):
            lines[start:end]=[text]
        blobs[key]=''.join(lines).encode('utf-8')
        if hashlib.sha256(blobs[key]).hexdigest()!=patch['result']:
            raise ValueError('Unexpected patched SDK module: '+module)
    blobs['source/javascript/kit/road-render.js']=(ROOT/'tools/road-render.js').read_bytes()
    # Native recovery controls and built-in setting labels follow the app language too.
    blobs['source/javascript/kit/i18n.js']=b"'use strict'; const l=require('../i18n'); module.exports={t:l.t,dict:{},getLanguage:l.language};\n"
    rt={k:app.get(k) for k in ('id','title','version','screens','settings','config','startWidget','nativeHeader','responsiveMain')}
    rt['stateIds']=state_ids;put_json('source/javascript/kit/app-spec.json',rt)
    for name in list(blobs):
        if name in ('source/rhmiData/application.json','rhmiData/application.json'):
            value=json.loads(blobs[name]);value['application']['version']=app['version'];put_json(name,value)
        elif name.endswith('/application.xml'):
            blobs[name]=xml.encode('utf-8')
        elif name.endswith('/uiDescription.json'):
            put_json(name,ui)
        elif (name.startswith('rhmiData/strings/') or name.startswith('source/rhmiData/variantGroups/Common/texts/')):
            put_json(name,strings)
    if app.get('startWidget'):
        # The pinned SDK emits the installed layout. Store also needs the same
        # resources in its ID7 package layout so MainApp can register the widget.
        with tempfile.TemporaryDirectory() as temp_dir:
            widget=Path(temp_dir)/'rhmiDataStartWidget'
            builder.build_start_widget(app,app['id'],icon_path,str(widget))
            for suffix in ('camera','banner','40','60','90','empty'):
                image=ROOT/'assets'/'widget-probes'/('sc-'+suffix+'.png')
                (widget/'resources'/image.name).write_bytes(image.read_bytes())
            for f in widget.rglob('*'):
                if not f.is_file():continue
                rel=f.relative_to(widget).as_posix()
                data=f.read_bytes()
                blobs['rhmiDataStartWidget/'+rel]=data
                package='source/rhmiDataStartWidget/'
                if rel=='application.json':
                    desc=json.loads(data)
                    a=desc['application']
                    desc['application']={k:a[k] for k in ('uuid','type','name','vendor','version','defaultLanguage','stringBundleUuid','resourceBundleUuid','entryPoints')}
                    desc['application']['uiDescriptions']=[{'applicationFilePath':'./uiDescriptions/ID7/application.xml','uiDescriptionFilePath':'./uiDescriptions/ID7/uiDescription.json','hmi':['ID7']}]
                    desc['application']['variantGroups']=[{'stringsPath':'./variantGroups/Common/texts','resourcesPath':'./variantGroups/Common/images','hmi':['ID7'],'brands':['BMW']}]
                    put_json(package+rel,desc)
                else:
                    folder,name=rel.split('/',1)
                    target={'uiDescription':'uiDescriptions/ID7','strings':'variantGroups/Common/texts','resources':'variantGroups/Common/images'}[folder]
                    blobs[package+target+'/'+name]=data
    # Include the project licence and camera/OSM attribution in both installation formats.
    blobs['source/LICENSE']= (ROOT.parent/'LICENSE').read_bytes()
    blobs['source/DATA-NOTICE.txt']=(ROOT/'DATA-NOTICE.txt').read_bytes()
    blobs['source/licenses/RobotoCondensed-OFL.txt']=(ROOT/'assets/fonts/RobotoCondensed-OFL.txt').read_bytes()
    out.mkdir(parents=True,exist_ok=True)
    manifest={}
    for extension in ('mgu','tgz'):
        target=out/(app['id']+'@'+app['version']+'.'+extension)
        with tarfile.open(target,'w:gz') as t:
            for name,raw in sorted(blobs.items()):
                if extension=='tgz':
                    if not name.startswith('source/'):continue
                    archive_name='package/'+name[len('source/'):]
                else:archive_name=name
                item=tarfile.TarInfo(archive_name);item.size=len(raw);item.mode=modes.get(name,0o644)
                item.mtime=db['revision'];t.addfile(item,io.BytesIO(raw))
        manifest[target.name]={'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'bytes':target.stat().st_size}
    (out/'BUILD-CHECKSUMS.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    print(json.dumps(manifest,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=ROOT.parent/'release-local')
    p.add_argument('--cache',type=Path,default=ROOT.parent/'.build-cache')
    a=p.parse_args();build(a.out,a.cache)

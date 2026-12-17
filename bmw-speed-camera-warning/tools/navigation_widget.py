"""Add an optional per-instance Asset dispatcher to the pinned widget PNG queue."""
def patch_mgu(data):
    src = data.decode('utf-8')
    old = "await this.comp.setValue(Number(spawnId), cell, rb.getResourceHandle(file), 'Asset');"
    new = """const handle = rb.getResourceHandle(file);
            if (this.pushWidgetAsset) await this.pushWidgetAsset(Number(spawnId), frame, handle);
            else await this.comp.setValue(Number(spawnId), cell, handle, 'Asset');"""
    error = ".catch((e) => log.warn('widget image ' + spawnId + ': ' + e))"
    notify = """.catch((e) => {
            log.warn('widget image ' + spawnId + ': ' + e);
            if (this.widgetImageError) this.widgetImageError(Number(spawnId), img, e);
        })"""
    for before, after in ((old, new), (error, notify)):
        if src.count(before) != 1:
            raise ValueError('Unexpected widget transport in pinned kit')
        src = src.replace(before, after)
    return src.encode('utf-8')

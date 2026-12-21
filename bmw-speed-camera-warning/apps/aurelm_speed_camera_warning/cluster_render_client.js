// SPDX-License-Identifier: MPL-2.0
// Copyright (C) 2026 Robert Nisipeanu
/**
 * Node 8 client for the cluster render service (../PROTOCOL.md): an app's
 * layers on the instrument cluster and the HUD. Copy this file into an app's
 * src/ and bundle it like any other module; it needs only the `net` and
 * `events` builtins.
 *
 *   const { ClusterRender } = require('./cluster_render_client.js');
 *   const cr = new ClusterRender('robertn_myapp');
 *   const badge = cr.image({ target: 'panel', klass: 'overlay', x: 1700, y: 40, w: 160, h: 64, iw: 160, ih: 64 });
 *   cr.on('layer', (ref, state, reason) => { ... });   // shown, waiting, suspended, stalled, hidden, error
 *   cr.on('target', (name, state, holder, reason, guideDisabled, disabled) => { ... });
 *   cr.on('budget', (capKb, maxKb, reason) => { ... });
 *   cr.on('ready', () => cr.pixels(badge, null, rgba));   // after every (re)connect
 *   cr.connect();
 *   ...
 *   cr.pixels(badge, [{ x: 0, y: 0, w: 40, h: 64 }], changedRows);   // only what changed
 *   cr.set(badge, { visible: false, rotate: 15 });
 *
 *   const font = cr.asset({ target: 'panel', format: 'r8', w: 256, h: 128 });
 *   cr.pixels(font, null, glyphs);
 *   const label = cr.effect({ target: 'panel', x: 40, y: 600, w: 300, h: 60, fs: GLYPH_FS, time: true });
 *   cr.bind(label, 'u_atlas', font);
 *   cr.uniform(label, 'u_cells', cells, { type: 'vec4' });
 *   const car = cr.mesh({ target: 'panel', x: 700, y: 200, w: 520, h: 400, cz: 6 });
 *   cr.part(car, 1, { vs: LIT_VS, fs: LIT_FS });
 *   cr.geometry(car, 1, { positions, normals, indices });
 *   cr.animate(car, { part: 1, property: 'rotate', keys: '0:0,0,0 4000:0,360,0', loop: true });
 *   cr.close();
 *
 * Nothing blocks and nothing queues without bound. The client reconnects
 * whenever the service goes, makes every asset and layer again with its last
 * settings: uniforms, mesh parts with their geometry and transforms, binds
 * and animations, and sends each image layer and asset whole; 'ready' then
 * asks the app for anything else. An image layer or asset is kept here
 * whole: what changed since it last went is sent as one update when the
 * socket takes it. A video frame not yet sent is replaced by the next
 * (newest wins).
 */
'use strict';

const net = require('net');
const EventEmitter = require('events');

const DEFAULT_PATH = '/dev/shm/cluster-render/render.sock';
const PROTO = 1;
const JSON_T = 0x4a;    /* 'J' */
const FRAME_T = 0x46;   /* 'F' */
const MESH_T = 0x4d;    /* 'M' */
const MAX_DIRTY = 16;
// Leave room for the frame header and up to 16 rectangle descriptors.
// Keep pixel writes short enough for control commands to pass between them.
const CHUNK = 48 * 1024;
function pending(l) { return l.whole || l.dirty.length || l.tailBytes; }
function takeRects(l) {
    if (!l.tailBytes) {
        l.tail = l.whole ? [{x:0,y:0,w:l.iw,h:l.ih}] : l.dirty;
        l.tailBytes = l.whole ? l.image.length : l.dirtyBytes;
        l.whole = false; l.dirty = []; l.dirtyBytes = 0;
    }
    const rects = [];
    let left = CHUNK - 19 - MAX_DIRTY * 8;
    while (l.tail.length) {
        const r = l.tail[0], row = r.w * l.bpp;
        const h = Math.min(r.h, Math.floor(left / row));
        if (!h) break;
        rects.push({x:r.x,y:r.y,w:r.w,h});
        left -= row * h; l.tailBytes -= row * h;
        if (h === r.h) l.tail.shift();
        else { r.y += h; r.h -= h; }
    }
    return rects;
}
const BACKOFF_MS = [250, 500, 1000, 2000];
const SET_KEYS = ['klass', 'z', 'x', 'y', 'w', 'h', 'visible', 'exclusive', 'prewarm', 'contend', 'guide_hold', 'yield',
    'opacity', 'rotate', 'sx', 'sy', 'px', 'py'];
const MESH_KEYS = ['projection', 'fov', 'ortho_h', 'near', 'far', 'cx', 'cy', 'cz', 'crx', 'cry', 'crz'];
const UNIFORM_WIDTH = { float: 1, vec2: 2, vec3: 3, vec4: 4, mat4: 16 };

function message(type, body) {
    const m = Buffer.alloc(5 + body.length);
    m.writeUInt32LE(body.length + 1, 0);
    m[4] = type;
    body.copy(m, 5);
    return m;
}

function jsonMessage(obj) {
    return message(JSON_T, Buffer.from(JSON.stringify(obj), 'utf8'));
}

/* A frame message: u32 ref, u64 id, u16 rect count, rects, pixels. */
function frameMessage(ref, id, rects, pixels) {
    const head = 14 + rects.length * 8;
    const packet = Buffer.allocUnsafe(5 + head + pixels.length);
    packet.writeUInt32LE(1 + head + pixels.length, 0);
    packet[4] = FRAME_T;
    const body = packet.slice(5);
    body.writeUInt32LE(ref >>> 0, 0);
    body.writeUInt32LE(id % 0x100000000, 4);
    body.writeUInt32LE(Math.floor(id / 0x100000000), 8);
    body.writeUInt16LE(rects.length, 12);
    rects.forEach((r, i) => {
        body.writeUInt16LE(r.x, 14 + i * 8);
        body.writeUInt16LE(r.y, 16 + i * 8);
        body.writeUInt16LE(r.w, 18 + i * 8);
        body.writeUInt16LE(r.h, 20 + i * 8);
    });
    pixels.copy(body, head);
    return packet;
}

// Pack dirty rows straight into the final message. The packet owns its bytes:
// later image updates must not change data queued in a backpressured socket.
function imageMessage(ref, rects, image, iw, bpp) {
    if (!rects.length) return frameMessage(ref, 0, rects, image);
    let size = 0;
    rects.forEach(r => { size += r.w * r.h * bpp; });
    const head = 14 + rects.length * 8, packet = Buffer.allocUnsafe(5 + head + size);
    packet.writeUInt32LE(1 + head + size, 0); packet[4] = FRAME_T;
    packet.writeUInt32LE(ref >>> 0, 5); packet.writeUInt32LE(0, 9); packet.writeUInt32LE(0, 13);
    packet.writeUInt16LE(rects.length, 17);
    let off = 5 + head;
    rects.forEach((r, i) => {
        packet.writeUInt16LE(r.x, 19 + i * 8); packet.writeUInt16LE(r.y, 21 + i * 8);
        packet.writeUInt16LE(r.w, 23 + i * 8); packet.writeUInt16LE(r.h, 25 + i * 8);
        const bytes = r.w * bpp;
        for (let y = 0; y < r.h; y++) {
            const start = ((r.y + y) * iw + r.x) * bpp;
            image.copy(packet, off, start, start + bytes); off += bytes;
        }
    });
    return packet;
}

/* A mesh message: u32 ref, part, vertices, indices, u8 mask, then the
 * float32 arrays and the u16 indices. */
function meshMessage(ref, part, g) {
    const v = g.positions.length / 3;
    const arrays = [g.positions, g.normals, g.texcoords, g.colors].filter((a) => a && a.length);
    const floats = arrays.reduce((n, a) => n + a.length, 0);
    const body = Buffer.alloc(17 + floats * 4 + g.indices.length * 2);
    body.writeUInt32LE(ref >>> 0, 0);
    body.writeUInt32LE(part >>> 0, 4);
    body.writeUInt32LE(v, 8);
    body.writeUInt32LE(g.indices.length, 12);
    body[16] = (g.normals && g.normals.length ? 1 : 0) | (g.texcoords && g.texcoords.length ? 2 : 0) |
        (g.colors && g.colors.length ? 4 : 0);
    let off = 17;
    arrays.forEach((a) => { for (let i = 0; i < a.length; i++, off += 4) body.writeFloatLE(a[i], off); });
    for (let i = 0; i < g.indices.length; i++, off += 2) body.writeUInt16LE(g.indices[i], off);
    return message(MESH_T, body);
}

function flag(v) { return v ? 1 : 0; }

// l.image holds the latest pixels. Keep only the regions that need reading.
// A large raster update often changes just the speed, caption and icons.
// Compare against the latest queued image. Record the union of edits, then
// read their newest bytes when the socket drains. Never split a live frame.
function rasterChanges(l,rect,px,off,stats){
    const row=rect.w*4;
    const cols=rect.w>440?4:1, rows=rect.h>108?4:1;
    const dx=Math.ceil(rect.w/cols),dy=Math.ceil(rect.h/rows);
    for(let y=0;y<rect.h;y+=dy)for(let x=0;x<rect.w;x+=dx){
        const w=Math.min(rect.w-x,dx),h=Math.min(rect.h-y,dy);
        let x0=w,x1=0,y0=h,y1=0;
        for(let j=0;j<h;j++){
            const src=off+(y+j)*row+x*4;
            const dst=((rect.y+y+j)*l.iw+rect.x+x)*4;
            if(!l.image.compare(px,src,src+w*4,dst,dst+w*4))continue;
            y0=Math.min(y0,j);y1=j+1;
            let a=0,b=w*4;
            while(a<x0*4&&px[src+a]===l.image[dst+a])a++;
            while(b>x1*4&&px[src+b-1]===l.image[dst+b-1])b--;
            x0=Math.min(x0,a>>2);x1=Math.max(x1,(b+3)>>2);
        }
        if(y1>y0)markDirty(l,{x:rect.x+x+x0,y:rect.y+y+y0,w:x1-x0,h:y1-y0},stats);
        if(l.whole)return;
    }
}
// When the rectangle list fills during an animation, combine the pair
// with least additional area instead of promoting the entire layer.
function compact(l,stats){
    let best=Infinity,first,second,box;
    for(let i=0;i<l.dirty.length;i++)for(let j=0;j<i;j++){
        const a=l.dirty[i],b=l.dirty[j],x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
        const w=Math.max(a.x+a.w,b.x+b.w)-x,h=Math.max(a.y+a.h,b.y+b.h)-y;
        const extra=w*h-a.w*a.h-b.w*b.h;
        if(extra<best){best=extra;first=i;second=j;box={x,y,w,h};}
    }
    l.dirty.splice(first,1);l.dirty[second]=box;
    l.dirtyBytes+=best*l.bpp;stats.merged++;
}
function markDirty(l, r, stats) {
    let area = r.w * r.h;
    for (let i = 0; i < l.dirty.length;) {
        const q = l.dirty[i], x = Math.min(q.x, r.x), y = Math.min(q.y, r.y);
        const w = Math.max(q.x + q.w, r.x + r.w) - x, h = Math.max(q.y + q.h, r.y + r.h) - y;
        if (w * h > area + q.w * q.h) { i++; continue; }
        l.dirtyBytes -= q.w * q.h * l.bpp;
        l.dirty.splice(i, 1);
        stats.merged++;
        r = {x, y, w, h}; area = w * h; i = 0;
    }
    if(l.rasterDiff&&l.dirty.length===MAX_DIRTY)compact(l,stats);
    l.dirtyBytes += area * l.bpp;
    if (l.dirty.length >= MAX_DIRTY || l.dirtyBytes + 8 * (l.dirty.length + 1) >= l.image.length) {
        l.whole = true; l.dirty = []; l.dirtyBytes = 0; stats.promoted++;
    } else l.dirty.push({x:r.x, y:r.y, w:r.w, h:r.h});
}

class ClusterRender extends EventEmitter {
    constructor(app, socketPath, now) {
        super();
        this.app = app;
        this.path = socketPath || DEFAULT_PATH;
        this.sock = null;
        this.ready = false;
        this.closed = true;
        this.backoff = 0;
        this.timer = null;
        this.layers = new Map();     /* ref -> { kind, opts, uniforms, parts, binds, anims, image, dirty, whole } */
        this.nextRef = 1;
        this.now = now || Date.now;
        this.flow = {blocks:0, maxDrainMs:0, merged:0, promoted:0, full:0, bytes:0};
        this.waitStart = null;
        this.cursor = 0;
        this.deferUpload = setImmediate;
        this.pendingFrames = new Map();   /* ref -> frame message waiting for the socket */
        this.blocked = false;
        this.inbuf = Buffer.alloc(0);
        this.backend = '';
        this.targets = '';
    }

    connect() {
        this.closed = false;
        this._open();
    }

    close() {
        this.closed = true;
        this.scheduled = null;
        this._unblock();
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        if (this.sock) this.sock.destroy();
        this.sock = null;
        this.ready = false;
    }

    _open() {
        if (this.closed || this.sock) return;
        const sock = net.connect(this.path);
        this.sock = sock;
        this.blocked = false;
        this.connected = false;
        this.inbuf = Buffer.alloc(0);
        sock.on('connect', () => {
            /* Everything made before now goes in the replay below. */
            this.connected = true;
            this._send({ op: 'hello', app: this.app, proto: PROTO });
            /* Assets first, so binds find them; binds and animations once
             * every layer and part is made. */
            [true, false].forEach((assets) => this.layers.forEach((l, ref) => {
                if ((l.kind === 'asset') !== assets) return;
                this._send(this._layerMsg(ref, l));
                l.parts.forEach((p) => {
                    this._send(p.msg);
                    if (p.geometry) this._write(p.geometry);
                    if (p.transform) this._send(p.transform);
                });
                Object.keys(l.uniforms).forEach((k) => this._send(l.uniforms[k]));
                if ((l.kind === 'image' || l.kind === 'asset') && l.have) { l.tail = null; l.tailBytes = 0; l.whole = true; l.dirty = []; l.dirtyBytes = 0; }
            }));
            this.layers.forEach((l) => Object.keys(l.binds).forEach((k) => this._send(l.binds[k].msg)));
            this.layers.forEach((l) => l.anims.forEach((m) => this._send(m)));
        });
        /* A socket close() let go is not this.sock any more: its late events
         * are ignored. */
        sock.on('data', (d) => { if (this.sock === sock) this._data(d); });
        sock.on('drain', () => {
            if (this.sock !== sock) return;
            this._unblock();
            // Flush the latest distance/animation commands before another
            // strip can occupy the socket. Never queue older GPS samples.
            if (this.ready) this.emit('writable');
            this._pump();
        });
        sock.on('error', () => {});
        sock.on('close', () => {
            if (this.sock !== sock) return;
            const wasReady = this.ready;
            this._unblock();
            this.cursor = 0; this.scheduled = null;
            this.layers.forEach(l => { l.queuedAt = null; });
            this.sock = null;
            this.ready = false;
            this.connected = false;
            this.pendingFrames.clear();
            this.preload = this.values = false;
            if (wasReady) this.emit('disconnected');
            this.layers.forEach((l, ref) => { if (l.kind === 'value') this.layers.delete(ref); });
            if (this.closed) return;
            const ms = BACKOFF_MS[Math.min(this.backoff, BACKOFF_MS.length - 1)];
            this.backoff++;
            this.timer = setTimeout(() => { this.timer = null; this._open(); }, ms);
        });
    }

    _data(d) {
        this.inbuf = this.inbuf.length ? Buffer.concat([this.inbuf, d]) : d;
        let off = 0;
        while (this.inbuf.length - off >= 5) {
            const len = this.inbuf.readUInt32LE(off);
            if (len < 1 || len > 8 * 1024 * 1024) { this.sock.destroy(); return; }
            if (this.inbuf.length - off < 4 + len) break;
            const type = this.inbuf[off + 4];
            const body = this.inbuf.slice(off + 5, off + 4 + len);
            off += 4 + len;
            if (type !== JSON_T) continue;
            let ev;
            try { ev = JSON.parse(body.toString('utf8')); } catch (e) { continue; }
            this._event(ev);
        }
        this.inbuf = this.inbuf.slice(off);
    }

    _event(ev) {
        if (ev.ev === 'hello') {
            this.backend = ev.backend;
            // Protocol v1 spans multiple releases. Never guess from a package
            // version, and never replay optional commands before a new hello.
            this.preload = ev.backend === 'id7' && ev.preload === 1;
            this.values = ev.backend === 'id7' && ev.values === 1;
            this.targets = ev.targets;
            this.ready = true;
            this.backoff = 0;
            this._pump();
            this.emit('ready');
        } else if (ev.ev === 'layer') {
            this.emit('layer', ev.ref, ev.state, ev.reason);
        } else if (ev.ev === 'target') {
            this.emit('target', ev.target, ev.state, ev.holder, ev.reason, ev.guide_disabled === 1, ev.disabled === 1, ev.rendering, ev.retry_in_ms);
        } else if (ev.ev === 'budget') {
            this.emit('budget', ev.cap_kb_per_s, ev.max_kb_per_s, ev.reason, ev.floor_kb_per_s);
        } else if (ev.ev === 'quarantine') {
            this.emit('quarantine', ev.reason);
        } else if (ev.ev === 'error') {
            this.emit('refused', ev.op, ev.ref, ev.reason);
        } else if (ev.ev === 'status') {
            this.emit('status', ev.text);
        }
    }

    _send(obj) { this._write(jsonMessage(obj)); }

    _write(m, stats) {
        if (!this.sock || !this.connected) return;
        if (m[4] === JSON_T) this.flow.commandBytes = (this.flow.commandBytes || 0) + m.length;
        if (!this.sock.write(m) && !this.blocked) {
            this.blocked = true; this.waitStart = this.now(); this.flow.blocks++;
            if(this.timing)this.timing.drainingAt=this.waitStart;
            this.blockStats = stats || (this.timing && this.timing.transfer[this.phase || 'idle']);
            if (this.blockStats) this.blockStats.blocks++;
        }
    }

    _unblock() {
        if (this.waitStart != null) {
            const ms = Math.round(this.now() - this.waitStart);
            this.flow.maxDrainMs = Math.max(this.flow.maxDrainMs, ms);
            if(this.timing&&this.timing.drain)this.timing.drain(ms);
            if (this.blockStats) this.blockStats.maxDrainMs = Math.max(this.blockStats.maxDrainMs, ms);
        }
        this.blockStats = null;
        this.waitStart = null; this.blocked = false;
    }

    queueReport() {
        const now = this.now(), q = Object.assign({}, this.flow, {ready:this.ready, pending:0, pendingBytes:0,
            drainMs:this.waitStart == null ? 0 : Math.round(now - this.waitStart)});
        for (const role of ['hud','kombi','plate']) if (q[role]) q[role] = Object.assign({}, q[role]);
        this.layers.forEach(l => {
            if (!pending(l)) return;
            q.pending++; q.pendingBytes += l.whole ? l.image.length : l.dirtyBytes + (l.tailBytes || 0);
            if (l.role) q[l.role].waitMs = l.queuedAt == null ? 0 : Math.round(now - l.queuedAt);
        });
        return q;
    }

    waiting(ref) {
        const l = this.layers.get(ref);
        return !!(l && pending(l));
    }

    _pump() {
        if (!this.sock || !this.ready || this.blocked || this.scheduled) return;
        // Only slice private banner assets. Raster fallback images are live
        // layers and must continue to be uploaded atomically.
        const cursor = this.cursor;
        const send = (l, ref) => {
            if (this.blocked || !pending(l)) return;
            const size = l.whole ? l.image.length : l.dirtyBytes;
            const slice = l.kind === 'asset' && l.role && (l.tailBytes || size + 19 + MAX_DIRTY * 8 > CHUNK);
            const full = l.whole;
            const rects = slice ? takeRects(l) : full ? [] : l.dirty;
            const packet = imageMessage(ref, rects, l.image, l.iw, l.bpp);
            if (!slice) { l.whole = false; l.dirty = []; l.dirtyBytes = 0; }
            const more = !!pending(l);
            this.cursor = ref;
            this.hudBurst = l.kind === 'asset' && l.role === 'hud' && l.phase === 'startup'
                ? Math.min(2, (this.hudBurst || 0) + 1) : 0;
            this.flow.bytes += packet.length;
            if (full) this.flow.full++;
            const ms = l.queuedAt == null ? 0 : Math.round(this.now() - l.queuedAt);
            const stats = this.timing && this.timing.transfer[l.phase || 'idle'];
            if (stats) {
                stats.bytes += packet.length; stats.packets++;
                stats.maxWaitMs = Math.max(stats.maxWaitMs, ms);
                stats.maxPacket = Math.max(stats.maxPacket, packet.length);
            }
            if (l.nextPhase && !l.tailBytes) {
                l.phase = l.nextPhase; l.nextPhase = null;
                l.queuedAt = this.now();
            }
            if (!more) {
                if (l.role) {
                    const stat = this.flow[l.role];
                    stat.sent++;
                    stat.maxWaitMs = Math.max(stat.maxWaitMs, ms);
                }
                l.queuedAt = null;
            }
            this._write(packet, stats);
            if (!more && l.role) this.emit('uploaded', ref);
            // Returning false from write means accepted, resume on drain.
            if (slice && !this.blocked) {
                const token = this.scheduled = {};
                this.deferUpload(() => {
                    if (this.scheduled !== token) return;
                    this.scheduled = null;
                    this._pump();
                });
            }
        };
        // Round-robin within a priority. Active textures precede speculative
        // warm-up, without starving the second display of the same warning.
        const todo = [];
        this.layers.forEach((l,ref) => { if (pending(l)) todo.push({l,ref}); });
        const rank = v => (v.l.urgent ? 0 : v.l.background ? 4 : 2) + (v.ref <= cursor ? 1 : 0);
        todo.sort((a,b) => rank(a) - rank(b));
        // HUD has the longer first activation on ID7. Give it two atlas
        // strips per KOMBI strip, only within the same startup priority.
        // Never delay an active upload for a background texture.
        if (todo.length > 1) {
            const head = todo[0].l;
            if (head.kind === 'asset' && head.phase === 'startup') {
                const preferHud = !(this.hudBurst >= 2);
                const i = todo.findIndex(({l}) => l.kind === 'asset' && l.phase === 'startup' &&
                    !!l.urgent === !!head.urgent && !!l.background === !!head.background && (l.role === 'hud') === preferHud);
                if (i > 0) todo.unshift(todo.splice(i, 1)[0]);
            }
        }
        for (const item of todo) {
            if (this.blocked || this.scheduled) return;
            send(item.l,item.ref);
        }
        if (this.scheduled) return;
        for (const ref of Array.from(this.pendingFrames.keys())) {
            if (this.blocked) break;
            const m = this.pendingFrames.get(ref);
            this.pendingFrames.delete(ref);
            this._write(m);
        }
    }

    _layerMsg(ref, l) {
        const o = l.opts;
        if (l.kind === 'asset') {
            return { op: 'asset', ref: ref, target: o.target, format: o.format || 'rgba8', w: o.w, h: o.h,
                sampling: o.sampling || 'nearest', wrap: o.wrap || 'clamp' };
        }
        const m = { op: 'layer', ref: ref, target: o.target, kind: l.kind };
        this._setFields(m, o);
        if (l.kind === 'video') {
            ['vw', 'vh', 'fps', 'level_bits', 'dirty_threshold', 'settle_ms', 'stall_ms'].forEach((k) => {
                if (o[k] !== undefined) m[k] = o[k];
            });
            if (o.pan_blocks !== undefined) m.pan_blocks = flag(o.pan_blocks);
        } else if (l.kind === 'image') {
            m.iw = o.iw;
            m.ih = o.ih;
            if (o.fps !== undefined) m.fps = o.fps;
            if (o.sampling) m.sampling = o.sampling;
        } else if (l.kind === 'mesh') {
            MESH_KEYS.forEach((k) => { if (o[k] !== undefined) m[k] = o[k]; });
        } else {
            m.fs = o.fs;
            if (o.vs) m.vs = o.vs;
            if (o.time_fps !== undefined) m.time_fps = o.time_fps;
            if (o.time) m.time = 1;
        }
        return m;
    }

    _setFields(m, o) {
        SET_KEYS.forEach((k) => {
            if (o[k] === undefined) return;
            const key = k === 'klass' ? 'class' : k;
            m[key] = typeof o[k] === 'boolean' ? flag(o[k]) : o[k];
        });
    }

    _uniformMsg(ref, name, v) {
        return { op: 'uniform', ref: ref, name: name, v: v.join(' ') };
    }

    _add(kind, opts) {
        const o = Object.assign({}, opts);
        const l = { kind: kind, opts: o, uniforms: {}, parts: new Map(), binds: {}, anims: new Map(), nextAnim: 1,
            dirty: [], dirtyBytes: 0, whole: false, have: false };
        if (kind === 'image') {
            o.iw = o.iw || o.w;
            o.ih = o.ih || o.h;
            if (!(o.iw > 0 && o.ih > 0 && o.iw <= 1920 && o.ih <= 720)) return 0;
            l.iw = o.iw;
            l.ih = o.ih;
            l.bpp = 4;
        } else if (kind === 'asset') {
            l.bpp = o.format === 'r8' ? 1 : 4;
            if (!(o.w > 0 && o.h > 0 && o.w <= 2048 && o.h <= 2048 && o.w * o.h * l.bpp <= 1920 * 720 * 4)) return 0;
            l.iw = o.w;
            l.ih = o.h;
        }
        if (l.bpp) l.image = Buffer.alloc(l.iw * l.ih * l.bpp);
        const ref = this.nextRef++;
        this.layers.set(ref, l);
        if (this.sock) this._send(this._layerMsg(ref, l));
        return ref;
    }

    /* opts: target, klass, z, x, y, w, h, visible, exclusive, prewarm,
     * contend, guide_hold, yield, opacity, rotate, sx, sy, px, py, then per kind (see
     * PROTOCOL.md); an image's iw and ih default to its w and h; an
     * effect's time: true takes u_time from the renderer's clock. A mesh's:
     * projection, fov, ortho_h, near, far and its camera cx, cy, cz, crx,
     * cry, crz (degrees, right-handed). Returns the layer's ref, 0 when
     * refused. */
    video(opts) { return this._add('video', opts); }
    image(opts, role) {
        const ref = this._add('image', opts);
        if (ref && (role === 'hud' || role === 'kombi' || role === 'plate')) {
            const layer=this.layers.get(ref);
            layer.role = role;
            layer.rasterDiff = layer.iw >= 400;
            if (!this.flow[role]) this.flow[role] = {sent:0, maxWaitMs:0};
        }
        return ref;
    }
    effect(opts) { return this._add('effect', opts); }
    mesh(opts) { return this._add('mesh', opts); }
    /* opts: target, format ('rgba8', 'r8'), w, h (up to 2048), sampling
     * ('nearest', 'bilinear'), wrap ('clamp', 'repeat'). */
    asset(opts) {
        const ref = this._add('asset', opts);
        if (ref && ['hud','kombi','plate'].includes(opts.role)) {
            this.layers.get(ref).role = opts.role;
            if (!this.flow[opts.role]) this.flow[opts.role] = {sent:0, maxWaitMs:0};
        }
        return ref;
    }

    // Connection-scoped options. A disconnected SpeedCAM drops the effects
    // and their values. Replayed raster cards opt in again only after hello.
    loadHidden(ref) {
        const l = this.layers.get(ref);
        if (!this.ready || !this.preload || !l || l.opts.visible) return false;
        this._send({ op:'set', ref, preload:1 });
        return true;
    }

    sharedValue(target, v) {
        if (!this.ready || !this.values) return 0;
        const ref = this.nextRef++;
        this.layers.set(ref, {kind:'value', opts:{target}, dirty:[], binds:{}, anims:new Map(), nextAnim:1});
        this._send({op:'value', ref, target, type:v.length===1?'float':'vec'+v.length, v:v.join(' ')});
        return ref;
    }
    setValue(ref, v) {
        this._send({op:'value', ref, v:v.join(' ')});
    }
    link(ref, name, value) {
        const layer=this.layers.get(ref), source=this.layers.get(value);
        if (!layer || !source || layer.opts.target!==source.opts.target) throw Error('value target');
        this._send({op:'link', ref, name, value});
    }

    set(ref, opts) {
        const l = this.layers.get(ref);
        if (!l || l.kind === 'asset') return;
        const keys = l.kind === 'mesh' ? SET_KEYS.concat(MESH_KEYS) : SET_KEYS;
        keys.forEach((k) => { if (opts[k] !== undefined) l.opts[k] = opts[k]; });
        const m = { op: 'set', ref: ref };
        this._setFields(m, opts);
        if (l.kind === 'mesh') MESH_KEYS.forEach((k) => { if (opts[k] !== undefined) m[k] = opts[k]; });
        this._send(m);
    }

    /* values: 1-4 numbers; or, with opts.type ('float', 'vec2', 'vec3',
     * 'vec4', 'mat4'), whole elements of it, up to 1024 numbers: an array
     * uniform. opts.part: a mesh layer's part. */
    uniform(ref, name, values, opts) {
        const l = this.layers.get(ref);
        const o = opts || {};
        if (!l || !values.length) return;
        const m = this._uniformMsg(ref, name, values);
        if (o.type) {
            const w = UNIFORM_WIDTH[o.type];
            if ((l.kind !== 'effect' && l.kind !== 'mesh') || !w || values.length > 1024 || values.length % w) return;
            m.type = o.type;
        } else if ((l.kind !== 'effect' && l.kind !== 'mesh') || values.length > 4) return;
        if (o.part) m.part = o.part;
        l.uniforms[(o.part || 0) + ':' + name] = m;
        this._send(m);
    }

    /* The effect layer's (or mesh part's) sampler samples the asset. */
    bind(ref, sampler, asset, part) {
        const l = this.layers.get(ref), a = this.layers.get(asset);
        if (!l || !a || a.kind !== 'asset') return;
        const m = { op: 'bind', ref: ref, sampler: sampler, asset: asset };
        if (part) m.part = part;
        l.binds[(part || 0) + ':' + sampler] = { asset: asset, msg: m };
        this._send(m);
    }

    /* A mesh layer's part, numbered from 1: opts vs, fs, depth, cull
     * ('back', 'front', 'none'), blend ('alpha', 'add', 'none'). */
    part(ref, part, opts) {
        const l = this.layers.get(ref);
        if (!l || l.kind !== 'mesh' || !(part > 0) || l.parts.has(part)) return false;
        const m = { op: 'part', ref: ref, part: part, vs: opts.vs, fs: opts.fs };
        if (opts.depth !== undefined) m.depth = flag(opts.depth);
        if (opts.cull) m.cull = opts.cull;
        if (opts.blend) m.blend = opts.blend;
        l.parts.set(part, { msg: m, geometry: null, transform: null });
        this._send(m);
        return true;
    }

    /* g: positions (xyz), normals (xyz), texcoords (uv), colors (rgba) per
     * vertex, the last three optional, and indices (triangles). The service
     * takes a part's new geometry at most once a second. */
    geometry(ref, part, g) {
        const l = this.layers.get(ref);
        const p = l && l.parts.get(part);
        const v = g.positions.length / 3;
        const per = (a, n) => !a || !a.length || a.length === v * n;
        if (!p || !(v >= 1 && v <= 65535 && Number.isInteger(v)) || !per(g.normals, 3) || !per(g.texcoords, 2) ||
            !per(g.colors, 4) || !(g.indices.length >= 3 && g.indices.length % 3 === 0 && g.indices.length <= 196605)) {
            return false;
        }
        for (let i = 0; i < g.indices.length; i++) if (!(g.indices[i] < v)) return false;
        p.geometry = meshMessage(ref, part, g);
        this._write(p.geometry);
        return true;
    }

    /* t: tx, ty, tz, rx, ry, rz (degrees, right-handed), sx, sy, sz.
     * False, and nothing sent, when a value is out of the service's range. */
    transform(ref, part, t) {
        const l = this.layers.get(ref);
        const p = l && l.parts.get(part);
        if (!p) return false;
        const keys = ['tx', 'ty', 'tz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].filter((k) => t[k] !== undefined);
        if (!keys.every((k) => typeof t[k] === 'number' && Math.abs(t[k]) <= (k[0] === 'r' ? 36000 : 1000000)))
            return false;
        /* The service merges each transform into the part's pose, so the
         * replay carries every field set so far. */
        p.transform = p.transform || { op: 'transform', ref: ref, part: part };
        keys.forEach((k) => { p.transform[k] = t[k]; });
        this._send(p.transform);
        return true;
    }

    /* opts: part, property ('rotate', 'translate', 'scale', 'uniform'),
     * name (the uniform's), keys ("t:v[,v,v] ..." or [[t, v...], ...], t in
     * ms), loop, interp ('linear', 'step'). Returns the animation's number,
     * 0 when refused here. */
    animate(ref, opts) {
        const l = this.layers.get(ref);
        if (!l || !opts.property || !opts.keys) return 0;
        const keys = typeof opts.keys === 'string' ? opts.keys
            : opts.keys.map((k) => k[0] + ':' + k.slice(1).join(',')).join(' ');
        // The protocol replaces a running track with the same id atomically.
        // Only reuse an id that is still live on this particular layer.
        const anim = opts.replace && l.anims.has(opts.replace) ? opts.replace : l.nextAnim++;
        const m = { op: 'animate', ref: ref, anim: anim, property: opts.property, keys: keys,
            loop: flag(opts.loop), interp: opts.interp || 'linear' };
        if (opts.part) m.part = opts.part;
        if (opts.name) m.name = opts.name;
        l.anims.set(anim, m);
        this._send(m);
        return anim;
    }

    stop(ref, anim) {
        const l = this.layers.get(ref);
        if (!l || !l.anims.delete(anim)) return;
        this._send({ op: 'stop', ref: ref, anim: anim });
    }

    /* A layer or an asset; an asset a layer samples stays (the service
     * refuses it). */
    drop(ref) {
        if (!this.layers.has(ref)) return;
        let sampled = false;
        this.layers.forEach((l) => Object.keys(l.binds).forEach((k) => { sampled = sampled || l.binds[k].asset === ref; }));
        if (!sampled) { this.layers.delete(ref); if (this.timing) this.timing.drop(ref); }
        this.pendingFrames.delete(ref);
        this._send({ op: 'drop', ref: ref });
    }

    frameBytes(ref) {
        const l = this.layers.get(ref);
        if (!l) return 0;
        if (l.kind === 'video') {
            const w = l.opts.vw || 1088, h = l.opts.vh || 480;
            return w * (h + (h >> 1));
        }
        return l.image ? l.image.length : 0;
    }

    /* A video frame: the whole 4:2:0 atlas. False while not connected. */
    frame(ref, atlas, id) {
        const l = this.layers.get(ref);
        if (!this.ready || !l || l.kind !== 'video' || atlas.length !== this.frameBytes(ref)) return false;
        this.pendingFrames.set(ref, frameMessage(ref, id || 0, [], atlas));
        this._pump();
        return true;
    }

    /* An image or asset update: rects ([{x, y, w, h}]) with their rows
     * packed one rect after another in px, or no rects (null) and the whole
     * image. */
    pixels(ref, rects, px, phase) {
        const l = this.layers.get(ref);
        if (!l || !l.image) return false;
        const iw = l.iw, ih = l.ih, bpp = l.bpp;
        const diff=l.rasterDiff&&l.have&&!l.whole;
        if (!rects || !rects.length) {
            if (px.length !== l.image.length) return false;
            if(diff)rasterChanges(l,{x:0,y:0,w:iw,h:ih},px,0,this.flow);
            else{
                l.tail = null; l.tailBytes = 0; l.nextPhase = null;
                l.whole = true;
                l.dirty = [];
                l.dirtyBytes = 0;
            }
            px.copy(l.image);
        } else {
            let need = 0;
            for (const r of rects) {
                if (!(r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= iw && r.y + r.h <= ih)) return false;
                need += r.w * r.h * bpp;
            }
            if (need !== px.length) return false;
            let off = 0;
            for (const r of rects) {
                if(diff&&!l.whole)rasterChanges(l,r,px,off,this.flow);
                for (let y = 0; y < r.h; y++) {
                    px.copy(l.image, ((r.y + y) * iw + r.x) * bpp, off, off + r.w * bpp);
                    off += r.w * bpp;
                }
                if (l.whole) { this.flow.merged++; continue; }
                if(!diff)markDirty(l, r, this.flow);
            }
        }
        l.have = true;
        if(!pending(l))return true;
        // Keep the remaining part of a cold upload in its original phase.
        // Changes to rows already queued are sent after the last strip.
        if (l.tailBytes) l.nextPhase = phase || this.phase || 'idle';
        else l.phase = phase || this.phase || 'idle';
        l.background = l.phase === 'startup' || l.phase === 'prediction';
        if (l.queuedAt == null) l.queuedAt = this.now();
        this._pump();
        return true;
    }

    status() { this._send({ op: 'status' }); }
}

module.exports = { ClusterRender, DEFAULT_PATH };

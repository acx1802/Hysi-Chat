/**
 * HYSI — Self-contained server (no external deps)
 * Uses Node's built-in http + manual WebSocket handshake (RFC 6455)
 */
'use strict';

const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const PORT   = 3000;
const PUBLIC = path.join(__dirname, 'public');

const messageHistory = [];
const clients        = new Set();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css' : 'text/css; charset=utf-8',
  '.js'  : 'application/javascript; charset=utf-8',
  '.ico' : 'image/x-icon',
};

function sanitize(s, max) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#x27;')
    .slice(0, max || 1000);
}

function isValidBase64(s) {
  return typeof s === 'string' && s.length > 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s);
}

function broadcast(obj) {
  const payload = JSON.stringify(obj);
  for (const c of clients) {
    if (!c.destroyed) wsSend(c, payload);
  }
}

// ── RFC 6455 WebSocket ────────────────────────
const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsHandshake(req, socket) {
  const key    = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + WS_MAGIC).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
}

function wsSend(socket, text) {
  const payload = Buffer.from(text, 'utf8');
  const len     = payload.length;
  let hdr;
  if (len < 126) {
    hdr = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    hdr = Buffer.alloc(4);
    hdr[0] = 0x81; hdr[1] = 126;
    hdr.writeUInt16BE(len, 2);
  } else {
    hdr = Buffer.alloc(10);
    hdr[0] = 0x81; hdr[1] = 127;
    hdr.writeBigUInt64BE(BigInt(len), 2);
  }
  try { socket.write(Buffer.concat([hdr, payload])); } catch (_) {}
}

function makeParser(onMsg) {
  let buf = Buffer.alloc(0);
  return function (chunk) {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      const masked  = !!(buf[1] & 0x80);
      let pLen = buf[1] & 0x7f, off = 2;
      if (pLen === 126) { if (buf.length < 4) return; pLen = buf.readUInt16BE(2); off = 4; }
      else if (pLen === 127) { if (buf.length < 10) return; pLen = Number(buf.readBigUInt64BE(2)); off = 10; }
      const total = off + (masked ? 4 : 0) + pLen;
      if (buf.length < total) return;
      if (opcode === 0x8) { buf = buf.slice(total); return; }
      if (opcode === 0x1 || opcode === 0x0) {
        const mk  = masked ? buf.slice(off, off + 4) : null;
        const raw = buf.slice(off + (masked ? 4 : 0), total);
        const dec = masked ? Buffer.from(raw.map((b, i) => b ^ mk[i % 4])) : raw;
        onMsg(dec.toString('utf8'));
      }
      buf = buf.slice(total);
    }
  };
}

// ── HTTP ──────────────────────────────────────
const server = http.createServer((req, res) => {
  if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  const fp = path.join(PUBLIC, path.normalize(p));
  if (!fp.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'text/plain', 'X-Frame-Options': 'DENY' });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  if ((req.headers['upgrade'] || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
  wsHandshake(req, socket);
  clients.add(socket);
  wsSend(socket, JSON.stringify({ type: 'history', messages: messageHistory }));
  broadcast({ type: 'userCount', count: clients.size });

  socket.on('data', makeParser((text) => {
    let data; try { data = JSON.parse(text); } catch { return; }
    if (data.type === 'chat') {
      const username = sanitize(data.username || 'Anonymous', 32);
      let encoded = String(data.message || '');
      if (!isValidBase64(encoded)) {
        encoded = Buffer.from(sanitize(encoded, 1000)).toString('base64');
      } else {
        encoded = sanitize(encoded, 1400);
      }
      if (!encoded) return;
      const msg = { type: 'chat', username, message: encoded, timestamp: Date.now(), id: crypto.randomBytes(6).toString('hex') };
      messageHistory.push(msg);
      if (messageHistory.length > 50) messageHistory.shift();
      broadcast(msg);
    }
  }));

  const cleanup = () => { clients.delete(socket); broadcast({ type: 'userCount', count: clients.size }); };
  socket.on('close', cleanup);
  socket.on('error', () => { cleanup(); try { socket.destroy(); } catch (_) {} });
});

server.listen(PORT, () => console.log('\n✦ HYSI is live → http://localhost:' + PORT + '\n'));

// Yalnızca bu bilgisayarda deneme için küçük sunucu.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  try {
    if (!/^[\w-]+\.\w+$/.test(name) || !types[extname(name)]) throw 0;
    const body = await readFile(new URL(name, import.meta.url));
    res.writeHead(200, { 'content-type': types[extname(name)] + '; charset=utf-8', 'cache-control': 'no-cache' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(5180, '127.0.0.1', () => console.log('http://localhost:5180'));

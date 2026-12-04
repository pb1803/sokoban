import server from './api/ws.mjs';
import fs from 'node:fs';
import path from 'node:path';

// Same WebSocket server for a Wi-Fi demo; no cloud storage needed locally.
server.removeAllListeners('request');
server.on('request', (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/ws') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ websocket: true }));
    }
    const name = url.pathname === '/' ? '/multiplayer.html' : url.pathname;
    const file = path.resolve('public', '.' + name);
    if (!file.startsWith(path.resolve('public') + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404); return res.end('Not found');
    }
    const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json' };
    res.setHeader('Content-Type', types[path.extname(file)] || 'text/plain');
    fs.createReadStream(file).pipe(res);
});
server.listen(Number(process.env.PORT || 8080), '0.0.0.0', () => console.log('Sokoban LAN: http://localhost:' + server.address().port + '/multiplayer.html'));

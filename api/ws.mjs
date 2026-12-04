import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import game from '../lib/rooms.cjs';

// Vercel serves this HTTP server directly. A GET upgrade opens a WebSocket.
const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ websocket: true, storage: game.cloud ? 'shared' : 'memory' }));
});
const wss = new WebSocketServer({ server, maxPayload: 2048 });

function send(ws, message) {
    if (ws.readyState === 1) ws.send(JSON.stringify(message));
}
function show(ws, room) {
    if (room.version <= ws.version) return;
    ws.version = room.version;
    send(ws, game.snapshot(room));
}
function broadcast(room) {
    for (const client of wss.clients) {
        if (client.code !== room.code) continue;
        if (!room.seats[0] || room.seats[client.player] !== client.secret) {
            send(client, { type: 'expired' });
            client.close();
        } else show(client, room);
    }
}

function solve(board, algorithm) {
    return new Promise((resolve, reject) => {
        const child = spawn(path.join(process.cwd(), 'engine', 'solver'));
        let output = '';
        const timer = setTimeout(() => { child.kill(); reject(Error('Solver timed out.')); }, 4500);
        child.stdout.on('data', data => output += data);
        child.on('error', error => { clearTimeout(timer); reject(error); });
        child.on('close', code => {
            clearTimeout(timer);
            if (code !== 0) return reject(Error('C++ solver failed.'));
            try { resolve(JSON.parse(output)); } catch (error) { reject(error); }
        });
        child.stdin.on('error', () => {});
        child.stdin.end(algorithm + ' ' + board.w + ' ' + board.h + '\n' +
            game.rowsForSolver(board).join('\n') + '\n');
    });
}

wss.on('connection', ws => {
    ws.version = 0;
    let queue = Promise.resolve();
    let reading = false;
    let lastMessage = Date.now();

    // A second Vercel instance may have accepted the other player.
    // Read the shared state and send it over the socket only when it changes.
    const timer = setInterval(async () => {
        if (Date.now() - lastMessage > 30 * 60000) return ws.close();
        if (!ws.code || reading) return;
        reading = true;
        try {
            const entry = await game.read(ws.code);
            if (!entry || entry.room.expires < Date.now()) {
                send(ws, { type: 'expired' }); ws.close();
            } else if (entry.room.seats[ws.player] !== ws.secret) {
                send(ws, { type: 'expired' }); ws.close();
            } else show(ws, entry.room);
        } catch { /* A temporary storage error can be retried next time. */ }
        finally { reading = false; }
    }, 1000);
    ws.on('close', () => clearInterval(timer));
    ws.on('error', () => clearInterval(timer));

    async function handle(raw) {
        lastMessage = Date.now();
        const m = JSON.parse(raw.toString());
        if (m.type === 'create' || m.type === 'join' || m.type === 'resume') {
            if (ws.code) throw Error('Already in a room.');
            let room, player, secret;
            if (m.type === 'create') {
                room = await game.create(m.index);
                player = 0;
                secret = room.seats[0];
            } else {
                const code = String(m.code || '').toUpperCase();
                if (!/^[A-F0-9]{10}$/.test(code)) throw Error('Enter the room code.');
                if (m.type === 'join') {
                    secret = game.token();
                    room = await game.update(code, r => {
                        if (r.seats[1]) throw Error('This room already has two players.');
                        r.seats[1] = secret;
                        return true;
                    });
                    player = 1;
                } else {
                    const entry = await game.read(code);
                    if (!entry || entry.room.expires < Date.now()) throw Error('Room expired or not found.');
                    room = entry.room;
                    secret = m.secret;
                    player = typeof secret === 'string' ? room.seats.indexOf(secret) : -1;
                    if (player < 0) throw Error('Your seat is no longer available.');
                }
            }
            ws.code = room.code;
            ws.player = player;
            ws.secret = secret;
            send(ws, { type: 'joined', code: room.code, player, secret });
            broadcast(room);
            return;
        }
        if (!ws.code) throw Error('Create or join a room first.');
        if (m.type === 'ping') return send(ws, { type: 'pong' });
        if (m.type === 'hint') {
            if (!['bfs','dfs','greedy','astar'].includes(m.algorithm)) throw Error('Choose an algorithm.');
            const entry = await game.read(ws.code);
            if (!entry || entry.room.expires < Date.now() || entry.room.seats[ws.player] !== ws.secret) throw Error('Room unavailable.');
            if (!entry.room.seats[1]) throw Error('Wait for Player 2.');
            const result = await solve(entry.room.board, m.algorithm);
            send(ws, { type: 'hint', version: entry.room.version, algorithm: m.algorithm, result });
            return;
        }
        if (!['move','reset','leave'].includes(m.type)) throw Error('Unknown message.');
        const room = await game.update(ws.code, r => {
            if (r.seats[ws.player] !== ws.secret) throw Error('Your seat is no longer available.');
            if (m.type === 'leave') {
                r.seats[ws.player] = null;
                return true;
            }
            if (m.type === 'reset') {
                if (ws.player !== 0) throw Error('Only the host can reset.');
                if (!game.validLevel(m.index)) throw Error('Choose a puzzle.');
                r.index = m.index;
                r.board = game.newBoard(m.index);
                return true;
            }
            if (!r.seats[0] || !r.seats[1]) throw Error('Wait for the other player.');
            if (typeof m.direction !== 'string' || !/^[UDLR]$/.test(m.direction)) return false;
            return game.move(r.board, ws.player, m.direction);
        });
        if (m.type === 'leave') { ws.code = null; ws.close(); }
        broadcast(room);
        if (m.type === 'move') send(ws, { type: 'ack' });
    }

    ws.on('message', raw => {
        // Process one message at a time from each player.
        queue = queue.then(() => handle(raw)).catch(error => {
            send(ws, { type: 'error', message: error.message });
        });
    });
});

export default server;

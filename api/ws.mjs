import http from 'node:http';
import { WebSocketServer } from 'ws';
import game from '../lib/rooms.cjs';
import { watchRoom, handleMessage } from '../lib/socket-room.mjs';

// Start the HTTP server and attach WebSocket to it.
const server = http.createServer(function(req, res) {
    res.setHeader('Content-Type', 'application/json');
    let storage = 'memory';
    if (game.cloud) storage = 'shared';
    res.end(JSON.stringify({ websocket: true, storage: storage }));
});
const wss = new WebSocketServer({ server, maxPayload: 2048 });

// Send data to one connected player.
function send(socket, message) {
    if (socket.readyState === 1) {
        socket.send(JSON.stringify(message));
    }
}

// Send a newer board, not an old copy.
function show(socket, room) {
    if (room.version <= socket.version) return;
    socket.version = room.version;
    send(socket, game.snapshot(room));
}

// Send the updated board to both players in the same room.
function broadcast(room) {
    for (const player of wss.clients) {
        if (player.code !== room.code) continue;
        if (!room.seats[0] || room.seats[player.player] !== player.secret) {
            send(player, { type: 'expired' });
            player.close();
        } else {
            show(player, room);
        }
    }
}

// Every new browser gets its own socket.
wss.on('connection', function(socket) {
    socket.version = 0;
    let queue = Promise.resolve();
    watchRoom(socket, send, show);

    // Receive messages in order and pass them to the game.
    socket.on('message', function(message) {
        queue = queue.then(function() {
            return handleMessage(socket, message, send, broadcast);
        }).catch(function(error) {
            send(socket, { type: 'error', message: error.message });
        });
    });
});

export default server;

// The actual WebSocket client. Page functions are in multiplayer-ui.js.

// Send a message to the game server.
function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
}

// Open a connection from this device to the server.
function connect(message) {
    closing = false;
    connecting = true;
    status('Connecting to WebSocket…');

    let scheme = 'ws://';
    if (location.protocol === 'https:') {
        scheme = 'wss://';
    }
    socket = new WebSocket(scheme + location.host + '/api/ws');
    const current = socket;

    // Create or join a room once connected.
    current.onopen = function() {
        send(message);
        controls();
    };

    // Receive the shared board and other room messages.
    current.onmessage = function(event) {
        receive(event, current);
    };

    current.onerror = function() {
        status('WebSocket connection interrupted.');
    };

    current.onclose = function() {
        disconnected(current);
    };
    controls();
}

// The player sends a direction, not a whole board.
function move(direction) {
    if (!room || connecting || pending) return;
    if (room.joined !== 2 || room.board.solved) return;
    if (!socket || socket.readyState !== 1) return;

    pending = true;
    send({ type: 'move', direction: direction });
    controls();
}

controls();
if (saved) connect(saved);

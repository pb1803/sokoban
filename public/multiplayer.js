const $ = id => document.getElementById(id);
const names = ['Double Push','Side by Side','Team Crossing'];
let socket, room = null, player = -1, saved = null, pending = false, hintBusy = false, closing = false, connecting = false;
try { saved = JSON.parse(sessionStorage.getItem('sokoban-room')); } catch {}
const invite = new URLSearchParams(location.search).get('room');
if (invite) $('roomInput').value = invite;
function status(text) { $('connection').textContent = text; }
function remember(data) {
    saved = data;
    if (data) sessionStorage.setItem('sokoban-room', JSON.stringify(data));
    else sessionStorage.removeItem('sokoban-room');
}
function controls() {
    const online = socket && socket.readyState === WebSocket.OPEN;
    const active = Boolean(room && online && !connecting && player >= 0 && room.joined === 2 && !room.board.solved);
    for (const button of document.querySelectorAll('[data-move]')) button.disabled = !active || pending;
    $('create').disabled = connecting || Boolean(saved);
    $('join').disabled = connecting || Boolean(saved);
    $('reset').disabled = !room || !online || player !== 0;
    $('hint').disabled = !active || hintBusy;
    $('puzzle').disabled = Boolean(saved && player !== 0);
    $('leave').disabled = !saved;
}
function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
function connect(message) {
    closing = false;
    connecting = true;
    status('Connecting to WebSocket…');
    const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://';
    socket = new WebSocket(scheme + location.host + '/api/ws');
    const current = socket;
    current.onopen = () => { send(message); controls(); };
    current.onmessage = event => {
        const data = JSON.parse(event.data);
        if (data.type === 'joined') {
            player = data.player;
            remember({ type: 'resume', code: data.code, secret: data.secret });
            $('roomInfo').hidden = false;
            $('roomCode').textContent = data.code;
            $('seat').textContent = 'You are Player ' + (player + 1);
            connecting = false;
            pending = false;
            status('Connected as Player ' + (player + 1));
        }
        if (data.type === 'state') {
            if (room && room.version !== data.version) $('hintResult').textContent = 'Board changed. Run a new hint if needed.';
            room = data;
            render();
        }
        if (data.type === 'ack') pending = false;
        if (data.type === 'hint') {
            hintBusy = false;
            if (!room || data.version !== room.version) $('hintResult').textContent = 'Board changed. Try again.';
            else if (data.result.solved) {
                const steps = [...data.result.path].map(d => (d === d.toUpperCase() ? 'P1 ' : 'P2 ') + d.toUpperCase());
                $('hintResult').textContent = data.algorithm.toUpperCase() + ': ' + steps.length + ' moves\n' + steps.join(' → ') + '\nExplored: ' + data.result.explored;
            } else $('hintResult').textContent = data.result.limited ? 'Search limit reached.' : 'No solution found.';
        }
        if (data.type === 'expired' || (data.type === 'error' && connecting)) {
            status(data.message || 'Room closed or expired.');
            remember(null); room = null; player = -1; closing = true; connecting = false;
            $('roomInfo').hidden = true; current.close();
        } else if (data.type === 'error') {
            pending = false; hintBusy = false; status(data.message);
        }
        controls();
    };
    current.onerror = () => { status('WebSocket connection interrupted.'); };
    current.onclose = () => {
        if (socket !== current) return;
        pending = false; hintBusy = false; connecting = false;
        if (!closing && saved) {
            status('Reconnecting…');
            setTimeout(() => { if (!closing && saved && socket === current) connect(saved); }, 1500);
        } else if (!closing) status('Could not connect. Try again.');
        controls();
    };
    controls();
}
function render() {
    const b = room.board;
    $('title').textContent = names[room.index];
    $('puzzle').value = room.index;
    $('moves').textContent = b.moves;
    $('pushes').textContent = b.pushes;
    $('targets').textContent = b.boxes.filter(p => b.tiles[p] === '.').length + '/' + b.boxes.length;
    const board = $('board');
    board.style.gridTemplateColumns = 'repeat(' + b.w + ',1fr)';
    board.style.setProperty('--ratio', b.w + '/' + b.h);
    board.style.maxWidth = Math.min(470,470*b.w/b.h) + 'px';
    board.innerHTML = '';
    for (let i = 0; i < b.tiles.length; i++) {
        const cell = document.createElement('div');
        cell.className = 'cell ' + (b.tiles[i] === '#' ? 'wall' : b.tiles[i] === '.' ? 'target' : '');
        if (b.boxes.includes(i)) cell.innerHTML = '<span class="token crate ' + (b.tiles[i] === '.' ? 'done">✓' : '">×') + '</span>';
        else if (b.players[0] === i) cell.innerHTML = '<span class="token player">P1</span>';
        else if (b.players[1] === i) cell.innerHTML = '<span class="token player p2">P2</span>';
        board.append(cell);
    }
    $('gameMessage').textContent = b.solved ? '✓ Puzzle solved together!' : room.joined === 1 ? 'Share the room code with Player 2.' : '2/2 seats joined. Move your own player.';
    controls();
}
function move(direction) {
    if (!room || connecting || pending || room.joined !== 2 || room.board.solved || !socket || socket.readyState !== 1) return;
    pending = true;
    send({ type: 'move', direction });
    controls();
}
$('create').onclick = () => connect({ type: 'create', index: Number($('puzzle').value) });
$('join').onclick = () => connect({ type: 'join', code: $('roomInput').value.trim().toUpperCase() });
$('reset').onclick = () => send({ type: 'reset', index: Number($('puzzle').value) });
$('leave').onclick = () => {
    closing = true; send({ type: 'leave' }); remember(null); room = null; player = -1;
    const previous = socket;
    $('roomInfo').hidden = true; $('board').innerHTML = ''; status('Left the room.');
    setTimeout(() => { if (previous) previous.close(); }, 500); controls();
};
$('copyCode').onclick = async () => {
    const url = location.origin + '/multiplayer.html?room=' + saved.code;
    try { await navigator.clipboard.writeText(url); status('Invitation copied.'); }
    catch { $('roomInput').value = saved.code; status('Share the room code shown above.'); }
};
$('hint').onclick = () => { hintBusy = true; $('hintResult').textContent = 'Running C++…'; send({ type: 'hint', algorithm: $('algorithm').value }); controls(); };
for (const button of document.querySelectorAll('[data-move]')) button.onclick = () => move(button.dataset.move);
document.addEventListener('keydown', event => {
    if (['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName) || event.ctrlKey || event.altKey || event.metaKey) return;
    const direction = { ArrowUp:'U',ArrowDown:'D',ArrowLeft:'L',ArrowRight:'R',w:'U',s:'D',a:'L',d:'R' }[event.key];
    if (direction) { event.preventDefault(); move(direction); }
});
setInterval(() => { if (saved) send({ type: 'ping' }); }, 15000);
controls();
if (saved) connect(saved);

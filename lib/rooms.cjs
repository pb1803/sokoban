const { randomBytes } = require('node:crypto');
const levels = require('../public/coop-levels.json');
const { get, put, BlobPreconditionFailedError } = require('@vercel/blob');

const rooms = new Map();
const cloud = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

// Locally, RAM is enough. On Vercel, both server instances need the same room file.
async function read(code) {
    if (!cloud) {
        const room = rooms.get(code);
        if (!room) return null;
        return { room: structuredClone(room), tag: room.version };
    }
    const file = await get('rooms/' + code + '.json', {
        access: 'private', useCache: false
    });
    if (!file) return null;
    return { room: await new Response(file.stream).json(), tag: file.blob.etag };
}

async function save(code, room, tag) {
    if (!cloud) {
        const old = rooms.get(code);
        if (tag !== undefined && (!old || old.version !== tag)) return false;
        if (tag === undefined && old) return false;
        rooms.set(code, structuredClone(room));
        return true;
    }
    const options = { access: 'private', contentType: 'application/json' };
    if (tag !== undefined) {
        options.allowOverwrite = true;
        options.ifMatch = tag;
    }
    try {
        await put('rooms/' + code + '.json', JSON.stringify(room), options);
        return true;
    } catch (error) {
        if (error instanceof BlobPreconditionFailedError) return false;
        throw error;
    }
}

function newBoard(index) {
    const rows = levels[index].rows;
    const tiles = rows.join('').split('');
    const players = [], boxes = [];
    for (let i = 0; i < tiles.length; i++) {
        const c = tiles[i];
        if (c === '@') players[0] = i;
        if (c === '2') players[1] = i;
        if (c === '$') boxes.push(i);
        if (c !== '#' && c !== '.') tiles[i] = ' ';
    }
    return { w: rows[0].length, h: rows.length, tiles, players, boxes, moves: 0, pushes: 0, solved: false };
}

function validLevel(index) {
    return Number.isInteger(index) && index >= 0 && index < levels.length;
}

// Only the server moves the pieces. A browser sends a direction, not a new board.
function move(board, player, direction) {
    const delta = { U: [0,-1], D: [0,1], L: [-1,0], R: [1,0] }[direction];
    if (!delta || board.solved) return false;
    function next(p) {
        const x = p % board.w + delta[0];
        const y = Math.floor(p / board.w) + delta[1];
        if (x < 0 || x >= board.w || y < 0 || y >= board.h) return -1;
        const q = y * board.w + x;
        if (board.tiles[q] === '#') return -1;
        return q;
    }
    const q = next(board.players[player]);
    if (q < 0 || board.players.includes(q)) return false;
    const box = board.boxes.indexOf(q);
    if (box !== -1) {
        const r = next(q);
        if (r < 0 || board.players.includes(r) || board.boxes.includes(r)) return false;
        board.boxes[box] = r;
        board.pushes++;
    }
    board.players[player] = q;
    board.moves++;
    board.solved = board.boxes.every(p => board.tiles[p] === '.');
    return true;
}

function token() { return randomBytes(24).toString('hex'); }
async function create(index) {
    if (!validLevel(index)) throw Error('Choose a puzzle.');
    if (cloud === false && process.env.VERCEL) throw Error('Room storage is not configured.');
    for (const [code, room] of rooms) {
        if (room.expires < Date.now()) rooms.delete(code);
    }
    const code = randomBytes(5).toString('hex').toUpperCase();
    const room = { code, index, board: newBoard(index), seats: [token(), null],
        version: 1, expires: Date.now() + 30 * 60000 };
    if (!await save(code, room)) throw Error('Please try creating a room again.');
    return room;
}

// Retry against the latest version if two moves arrive at nearly the same time.
async function update(code, change) {
    for (let attempt = 0; attempt < 8; attempt++) {
        const entry = await read(code);
        if (!entry || entry.room.expires < Date.now()) throw Error('Room expired or not found.');
        const room = entry.room;
        if (!change(room)) return room;
        room.version++;
        if (room.seats[0]) room.expires = Date.now() + 30 * 60000;
        else room.expires = 0;
        if (await save(code, room, entry.tag)) return room;
    }
    throw Error('Both players moved at once. Please try again.');
}

function snapshot(room) {
    return { type: 'state', code: room.code, index: room.index, board: room.board,
        joined: room.seats[1] ? 2 : 1, version: room.version };
}

// Turn the live board back into the same text input that main.cpp already reads.
function rowsForSolver(board) {
    const cells = board.tiles.slice();
    for (const p of board.boxes) cells[p] = cells[p] === '.' ? '*' : '$';
    const a = board.players[0], b = board.players[1];
    cells[a] = cells[a] === '.' ? '+' : '@';
    cells[b] = cells[b] === '.' ? '&' : '2';
    const rows = [];
    for (let y = 0; y < board.h; y++) rows.push(cells.slice(y * board.w, (y + 1) * board.w).join(''));
    return rows;
}

module.exports = { read, create, update, move, newBoard, validLevel, snapshot, token, rowsForSolver, cloud };

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { WebSocket } = require('ws');
const game = require('../lib/rooms.cjs');
const levels = require('../public/coop-levels.json');

async function test(url) {
    const sockets = [];
    function client() {
        const ws = new WebSocket(url);
        sockets.push(ws);
        const inbox = [];
        ws.on('message', raw => inbox.push(JSON.parse(raw)));
        const open = new Promise((resolve,reject) => { ws.once('open',resolve); ws.once('error',reject); });
        return { ws, open, send: data => ws.send(JSON.stringify(data)), async wait(predicate) {
            const end = Date.now() + 12000;
            while (Date.now() < end) {
                const i = inbox.findIndex(predicate);
                if (i !== -1) return inbox.splice(i,1)[0];
                await new Promise(resolve => setTimeout(resolve,25));
            }
            throw Error('Timed out waiting for WebSocket message');
        }};
    }
    try {
        const a = client(), b = client(); await Promise.all([a.open,b.open]);
        a.send({type:'create',index:0});
        const joined = await a.wait(m => m.type==='joined');
        b.send({type:'join',code:joined.code});
        const second = await b.wait(m => m.type==='joined'); assert.equal(second.player,1);
        await a.wait(m => m.type==='state' && m.joined===2);
        await b.wait(m => m.type==='state' && m.joined===2);
        const c = client(); await c.open; c.send({type:'join',code:joined.code});
        await c.wait(m => m.type==='error'); c.ws.close();
        a.send({type:'move',direction:'U'}); b.send({type:'move',direction:'U'});
        const [x,y] = await Promise.all([a.wait(m=>m.type==='state'&&m.board.solved),b.wait(m=>m.type==='state'&&m.board.solved)]);
        assert.deepEqual(x.board,y.board); assert.equal(x.board.moves,2);
        a.send({type:'reset',index:1});
        await b.wait(m=>m.type==='state'&&m.index===1&&m.board.moves===0);
        b.ws.close();
        const resumed = client(); await resumed.open;
        resumed.send({type:'resume',code:joined.code,secret:second.secret});
        assert.equal((await resumed.wait(m=>m.type==='joined')).player,1);
        await resumed.wait(m=>m.type==='state'&&m.index===1);
        a.send({type:'hint',algorithm:'astar'});
        const hint = await a.wait(m=>m.type==='hint'); assert(hint.result.solved);
        a.send({type:'leave'});
        await resumed.wait(m=>m.type==='expired');
        console.log('Two WebSocket clients: join, full-room rejection, concurrent moves, synchronized win, reset, reconnect and C++ hint passed.');
    } finally { for (const ws of sockets) ws.terminate(); }
}
(async () => {
    if (process.argv[2]) return test(process.argv[2]);
    const collision = game.newBoard(1);
    collision.players = [29,30];
    assert.equal(game.move(collision,0,'R'),false);
    collision.players = [29,11];
    assert.equal(game.move(collision,0,'U'),false);
    assert.equal(collision.moves,0);
    console.log('Player collision and box-push collision checks passed.');
    for (let i=0;i<levels.length;i++) {
        for (const algorithm of ['bfs','dfs','greedy','astar']) {
            const board = game.newBoard(i);
            const rows = game.rowsForSolver(board);
            const run = spawnSync('./engine/solver',[],{input:algorithm+' '+board.w+' '+board.h+'\n'+rows.join('\n')+'\n',encoding:'utf8',timeout:5000});
            assert.equal(run.status,0,run.stderr);
            const result = JSON.parse(run.stdout);
            if (algorithm==='astar'||i===0) assert(result.solved);
            if (result.solved) {
                for (const d of result.path) assert(game.move(board,d===d.toUpperCase()?0:1,d.toUpperCase()));
                assert(board.solved); assert.equal(board.pushes,result.pushes);
            }
        }
    }
    // Test on RAM during builds; production uses a shared private room file.
    delete process.env.BLOB_READ_WRITE_TOKEN;
    // rooms.cjs was loaded before the environment was changed; use a fresh module.
    delete require.cache[require.resolve('../lib/rooms.cjs')];
    delete process.env.VERCEL;
    const { default: server } = await import('../api/ws.mjs');
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    try { await test('ws://127.0.0.1:'+server.address().port+'/api/ws'); }
    finally { server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});

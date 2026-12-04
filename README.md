# Sokoban Lab

Interactive DAA course project: manual Sokoban, automatic solution replay, real C++ benchmarks, and a viva source viewer.

## Architecture
- public/: static HTML, CSS and browser JavaScript (UI and legal gameplay only).
- public/cpp/: exactly five .cpp files plus common.h. Four small independent solver functions and main.cpp for input/output.
- api/solve.js: validates a level and algorithm, invokes the compiled native C++ executable.
- Vercel compiles C++ at install time, packages engine/solver in the function, and serves the static UI.

## Local testing (Linux/macOS or WSL)
npm run build:cpp
npm test
npx vercel dev

Or run a single algorithm directly:
printf 'bfs 5 5\n#####\n# . #\n# $ #\n# @ #\n#####\n' | ./engine/solver

On Windows, use WSL or compile with a C++17 compiler. No database or API key required.

## Viva
BFS: FIFO queue. DFS: LIFO stack with best depth and 60-move cap. Greedy: min-heap ordered by h. A*: min-heap ordered by g+h, best g per state.
A state contains the player and box positions, with fixed walls/targets. All four search the same graph; cost is total moves, not pushes. Shared safe wall-corner pruning, 60,000 expansion limit and 1.8 second time limit. Exhaustion and resource limits are different. The nearest-target Manhattan sum is admissible and consistent (one push changes h by at most one). BFS and A* return shortest-move solutions if they find a goal. All runtime measurements are actual C++ execution time; no mock benchmarks.

Complexity: V is reachable states, E legal transitions. BFS O(V+E) graph operations; depth-aware DFS may revisit states; priority searches incur heap and heuristic costs. State/path copies add overhead. If F is walkable cells and B boxes, at most C(F,B)*(F-B) states are possible.

## Simplified C++ syntax
BFS and Greedy use explicit visited.count() and visited.insert(). DFS uses a depth map so shorter routes can be explored. Greedy stores h in each queued node; A* stores g, h and f. Named CompareH and CompareF structs replace lambda functions and decltype. The priority queue compares cached integer scores. No changes to the game rules, limits, or API.

See [VIVA.md](VIVA.md) for quick code modification exercises.

## Online multiplayer (WebSocket over TCP)
Open /multiplayer.html on two devices. Host chooses a puzzle and creates a room. Share the invitation or 10-character code; the second player joins. Both can move with arrows/WASD or touch controls. Only the host resets or changes puzzles. Each client controls its own seat, and the server validates moves. Reconnect restores the seat in the same browser tab. Rooms expire after 30 minutes without a state-changing action. No sign-in or Supabase.

On Vercel, a private Blob file stores each room because two WebSocket connections can land on different instances. Conditional writes avoid lost moves; the server checks shared state every second and sends changed snapshots over the socket. Blob operations and function usage count toward Vercel quotas. A local LAN demo uses RAM instead: run npm install, npm run build:cpp (WSL/Linux/macOS), then npm start. On a second device on the same Wi-Fi, open http://HOST_IP:8080/multiplayer.html. Allow port 8080 in the host firewall. The LAN server serves the multiplayer demo; the hosted single-player page is unchanged.

### What changed for the viva
- common.h: outer player loop, collision checks and lowercase P2 moves.
- main.cpp: parse a second player (2 or & on a target).
- api/ws.mjs: receive messages, validate player identity, broadcast updated board.
- lib/rooms.cjs: room state, legal moves and concurrent update protection.
- public/multiplayer.html/js/css: small separate online workspace. index.html adds a link.
- package.json / vercel.json: ws and Blob dependencies, build/test configuration.
- All four search algorithm files are unchanged. Each move still costs one. The multiplayer C++ hint searches the current board, with uppercase P1 and lowercase P2 moves.

For a two-client smoke test on a running deployment: node tests/multiplayer.cjs wss://sokoban-lab.vercel.app/api/ws

### Short networking files for the viva
The networking code is in `api/ws.mjs` (server) and `public/multiplayer.js` (browser). Both use ordinary named functions and contain the actual connect, send and receive operations. Room actions, solver execution and cross-instance synchronization are in `lib/socket-room.mjs`; page drawing and event handlers are in `public/multiplayer-ui.js`. No game features were removed. The two short files use their helper files, so keep the whole project together.

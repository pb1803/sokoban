#pragma once
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <iostream>
#include <queue>
#include <stack>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>
using namespace std;
struct Board { int w,h; string tiles; vector<int> targets; };
struct Node {
    string state, path;
    int pushes = 0;
    int g = 0;  // moves already made
    int h = 0;  // estimated moves remaining
    int f = 0;  // total estimated cost
};
struct Result {
    bool solved=false, limited=false;
    string path;
    int pushes=0, explored=0, generated=0, peak=1;
};
inline const string directions="UDLR";
inline int neighbor(const Board& b,int p,char d) {
    int x=p%b.w,y=p/b.w;
    if(d=='U') --y; if(d=='D') ++y;
    if(d=='L') --x; if(d=='R') ++x;
    if(x<0||y<0||x>=b.w||y>=b.h) return -1;
    int q=y*b.w+x;
    return b.tiles[q]=='#'?-1:q;
}
inline bool goal(const Board& b,const string& s) {
    for(int t:b.targets) if(s[t]!='B') return false;
    return true;
}
// Shared legal-move generator. Reject permanent non-target wall corners.
inline vector<Node> successors(const Board& b,const Node& n) {
    vector<Node> out;
    // Each player gets the same four possible moves.
    string players = "PQ";
    string secondDirections = "udlr";
    for (int i = 0; i < 2; i++) {
        char player = players[i];
        int p = -1;
        for (int k = 0; k < (int)n.state.size(); k++) {
            if (n.state[k] == player) { p = k; break; }
        }
        if (p == -1) continue; // Single-player boards have no Q.
        for (int j = 0; j < 4; j++) {
            char d = directions[j];
            int q=neighbor(b,p,d);
            if(q<0) continue;
            // A player cannot walk through the other player.
            if(n.state[q]=='P'||n.state[q]=='Q') continue;
            Node c=n;
            if(n.state[q]=='B') {
                int r=neighbor(b,q,d);
                if(r<0||n.state[r]=='B') continue;
                if(n.state[r]=='P'||n.state[r]=='Q') continue; // No pushing into a player.
                if(b.tiles[r]!='.' &&
                   (neighbor(b,r,'U')<0||neighbor(b,r,'D')<0) &&
                   (neighbor(b,r,'L')<0||neighbor(b,r,'R')<0)) continue;
                c.state[r]='B'; ++c.pushes;
            }
            c.state[p]=' ';
            c.state[q]=player;
            // Capital letters are P1's moves; small letters are P2's.
            if (i == 0) c.path += d;
            else c.path += secondDirections[j];
            out.push_back(c);
        }
    }
    return out;
}
// Manhattan distance between two cells (row and column).
inline int manhattan(const Board& board, int a, int b) {
    int rowDistance = abs(a / board.w - b / board.w);
    int colDistance = abs(a % board.w - b % board.w);
    return rowDistance + colDistance;
}

// Add the nearest-target distance of every box.
inline int heuristic(const Board& board, const string& state) {
    int total = 0;
    for (int box = 0; box < (int)state.size(); box++) {
        if (state[box] != 'B') continue;
        int nearest = 100000;
        for (int target : board.targets)
            nearest = min(nearest, manhattan(board, box, target));
        total += nearest;
    }
    return total;
}
inline bool budget(Result& r,chrono::steady_clock::time_point start) {
    if(r.explored>=60000 ||
       chrono::steady_clock::now()-start>chrono::milliseconds(1800)) {
        r.limited=true; return false;
    }
    return true;
}
inline Result solved(Result r,const Node& n) {
    r.solved=true; r.path=n.path; r.pushes=n.pushes; return r;
}
Result bfs(const Board&,const Node&);
Result dfs(const Board&,const Node&);
Result greedy(const Board&,const Node&);
Result astar(const Board&,const Node&);

// SPDX-License-Identifier: GPL-2.0-or-later
#include "league-follow-policy.h"
#include <cassert>
using namespace league_follow;
int main() {
    const Key client{10, 100, 1, Role::Client};
    const Key game{20, 200, 2, Role::Game};
    const Key recreated{30, 200, 2, Role::Game};
    const Key newGame{20, 200, 3, Role::Game}; // reused PID and HWND, new process
    Policy policy;
    policy.committed(client);
    assert(policy.choose({true, false, {client}}) == client);
    assert(policy.choose({true, true, {client}}) == client); // process before window
    assert(policy.choose({true, true, {client, game}}) == game);
    // An enumerated game is not a committed capture; stay in lobby if it vanishes.
    assert(policy.choose({true, true, {client}}) == client);
    policy.committed(game);
    assert(!policy.choose({true, true, {client}})); // game window temporarily lost
    assert(policy.choose({true, true, {client, recreated}}) == recreated);
    policy.committed(recreated);
    assert(!policy.choose({true, false, {client}})); // first absent observation
    assert(!policy.choose({false, false, {client}})); // failed enumeration resets exit
    assert(!policy.choose({true, false, {client}}));
    assert(policy.choose({true, false, {client}}) == client); // second confirmed exit
    policy.committed(client);
    assert(policy.choose({true, true, {client, newGame}}) == newGame);
    assert(policy.choose({true, true, {client, game, recreated}}) == client); // ambiguous game
    policy.committed(game);
    assert(policy.choose({true, true, {client, game, recreated}}) == game);
    assert(!policy.choose({true, true, {client, newGame, recreated}})); // no ambiguous new target
    assert(!policy.choose({true, false, {}}));
    assert(!policy.choose({true, false, {}})); // no client yet
    assert(policy.choose({true, false, {client}}) == client); // client recreated later
}

# Shared services

Share a program that runs on your computer, such as a Minecraft server, with
other people on your Vibekord server. Nobody has to open a port on their router.
It is off by default.

## Turn it on

1. Back up the data folder before you update to a release candidate.
2. Turn it on in **Server Settings > Shared services**.
3. In **Roles**, give people **Share services**, **Join shared services**, or
   both. Owners have both.

Everybody who shares or joins needs the desktop app that belongs to this
version. In a browser, or with an older app, the list is only for looking. Older
apps keep working without it, and original Sharkord servers do not show it.

## Share

1. Start your game server, open **Shared services** below **Threads** and press
   **Share a service**.
2. Pick the game or press **Enter a port**. Games that are not recognized are
   below **Other programs**. TCP and UDP ports from 1024 to 65535 work. The
   first port is the game port, the one people enter to join. Additional ports
   are for extra connections and usually optional.
3. Make it public for everyone who may join, or private for the people you pick.
   Nobody else sees a private service.
4. Keep **Save for next time** on, and one click shares it again. When the game
   uses another port, you check the ports first.

The list of programs and what you saved stay on your computer. The server only
learns the name, the game and the ports of what you share.

You see who is connected, can remove people and can stop at any time. Sharing
also ends when you sign out or close the app, and about a minute after the
program was closed.

## Notifications

Below the list you choose whether to hear about public services, private ones or
both. In the app both are on at first, in a browser both are off.

## Icons

The server looks for an icon when somebody shares a game it knows, at Steam or,
with a key, at SteamGridDB. It only sends the name of the game, and nothing for
other names. Games that are not on Steam, such as Minecraft, get a symbol.

For better icons, create a free key at SteamGridDB and save it in **Server
Settings > Shared services**. SteamGridDB then always comes first, also for
games that have an icon or a symbol already. The key stays on the server and is
not shown again.

## Join

Press **Connect** and enter the shown address in the game, for example
`127.0.0.2:25565`. The app asks once per server before it opens ports on your
computer. On Windows and Linux every service gets its own address, so two of
them can use the same port. macOS only has `127.0.0.1`, so there a port can be
used once.

The address stays the same, so you can save it in the game. A Minecraft world has port
`25565` on your computer, whichever one it has for the person sharing. Another service with
one port keeps the port you first got, as long as its name stays the same. If another
program has that port, the app calculates one from the person sharing and the name of the
service, so it is always the same as well. Only when that one is taken too, the address can
be another one for once. Services with
several ports always keep their numbers.

Minecraft Java also lists the world in its multiplayer menu, as if it were in your
network. The app announces it on your computer only. This also works for a world opened to
LAN, when the person sharing picked it from the list. Other games have to be given the
address.

## Direct connections

At first everything goes through the server, which hides your IP address from the others.
A direct connection leaves the server out and is often faster. It needs the consent of
both people:

- Who shares turns on **Allow direct connections** while setting up the service, or presses
  **Direct** in its card. The card also asks everyone who is connected to change over, and
  **Through the server** moves all of them back.
- Who joins presses **Direct** in the card, or turns on **Use direct connections when
  possible** below the list.

The app asks once per server, because the other person could then find out your IP address.
**Revoke** in the settings of the app takes the consent back.

Both can change it at any time and the game stays connected. The new way is ready before
the old one ends. When a direct connection is lost, the app continues through the server
and tries again later. Connected people also stay signed in to the server, so removing
somebody or turning the feature off ends direct connections as well.

The owner can turn direct connections off. For people in different networks, open one more
port: the UDP port after the one for voice, `40001/udp` unless you changed
`SHARKORD_WEBRTC_PORT`. An app asks there under which address it can be reached from
outside (STUN), nothing else goes through it. If the server
runs in your own network, also set `SHARKORD_WEBRTC_INTERNAL_ANNOUNCED_ADDRESS`, because
many routers do not reach their own public address from inside. If you cannot open the port, enter another STUN
server in the settings. That one then sees the IP addresses of those who connect directly.

Without either, a direct connection usually only works in the same network, in a VPN or
over IPv6. Some routers and mobile networks do not allow one at all, and the connection
stays with the server.

## What to know before you share

- To the game, everybody seems to play on your computer. A ban by IP address
  hits everyone, and anything the game allows only locally is allowed for
  everyone who joins. Use an allowlist or accounts in the game.
- Never share a port for remote control, such as RCON, or a database.
- While you are connected, other programs on your computer can reach the service
  too.

## Traffic and encryption

Unless two people are connected directly, their traffic goes through the Vibekord server.
The owner sets a limit per user for it, 50 Mbit/s at first. A service with several players costs the server the traffic
of each of them, in and out.

The two desktop apps encrypt what they send each other (X25519, HKDF and
AES-256-GCM) with new keys for every connection. The server passes it on without
reading it. Direct connections use the same encryption, and the apps exchange their
addresses through it, so the server does not get to read them. It still sees who is connected, when and how much. Everyone who is
connected can find out who else is. The keys are not compared by the people yet,
so a manipulated server could pretend to be the other side. Only use servers you
trust.

The server log says who shares what, who connects and for how long, how much was
sent and why it ended.

## Turn it off

The switch in the server settings ends every connection at once and hides the
entry.

Before you go back to an original Sharkord server or an older version, take both
permissions away from all roles. The settings stay in the plugin storage and do
no harm.

# Shared services

Share a program that runs on your computer, such as a Minecraft server, with other
people on your Vibekord server. Nobody has to open a port on their router. It is off by
default.

## Turn it on

1. Back up the data folder before you update to a release candidate.
2. Turn it on in **Server Settings > Shared services**.
3. In **Roles**, give people **Share services**, **Join shared services**, or both.
   Owners have both.

Everybody who shares or joins needs the desktop app that belongs to this version. In a
browser, or with an older app, the list is only for looking. Older apps keep working
without it, and original Sharkord servers do not show it.

## Share

1. Start your game server, open **Shared services** below **Threads** and press **Share a service**.
2. Pick the game or enter its port yourself. Games that are not recognized are below
   **Other programs**. TCP and UDP ports from 1024 to 65535 work.
3. Share it with everyone who may join, or with selected people only.

You see who is connected, can remove people and can stop at any time. Sharing also ends
when you sign out or close the app, and about a minute after the program was closed.

## Join

Press **Connect** and enter the shown address in the game, for example
`127.0.0.2:25565`. The app asks once per server before it opens ports on your computer.
On Windows and Linux every service gets its own address, so two of them can use the same
port. macOS only has `127.0.0.1`, so there a port can be used once.

## What to know before you share

- To the game, everybody seems to play on your computer. A ban by IP address hits
  everyone, and anything the game allows only locally is allowed for everyone who joins.
  Use an allowlist or accounts in the game.
- Never share a port for remote control, such as RCON, or a database.
- While you are connected, other programs on your computer can reach the service too.

## Traffic and encryption

All traffic goes through the Vibekord server. The owner sets a limit per user, 50 Mbit/s
at first. A service with several players costs the server the traffic of each of them, in
and out.

The two desktop apps encrypt what they send each other (X25519, HKDF and AES-256-GCM) with
new keys for every connection. The server passes it on without reading it. It still sees
who is connected, when and how much. The keys are not compared by the people yet, so a
manipulated server could pretend to be the other side. Only use servers you trust.

The server log says who shares what, who connects and for how long, how much was sent and
why it ended.

## Turn it off

The switch in the server settings ends every connection at once and hides the entry.

Before you go back to an original Sharkord server or an older version, take both
permissions away from all roles. The settings stay in the plugin storage and do no harm.

import direct0 from '@/assets/garage/direct-0.webm';
import direct1 from '@/assets/garage/direct-1.webm';
import direct2 from '@/assets/garage/direct-2.webm';
import direct3 from '@/assets/garage/direct-3.webm';
import direct4 from '@/assets/garage/direct-4.webm';
import game0 from '@/assets/garage/game-0.webm';
import game1 from '@/assets/garage/game-1.webm';
import game2 from '@/assets/garage/game-2.webm';
import game3 from '@/assets/garage/game-3.webm';
import game4 from '@/assets/garage/game-4.webm';
import game5 from '@/assets/garage/game-5.webm';
import game6 from '@/assets/garage/game-6.webm';
import game7 from '@/assets/garage/game-7.webm';
import game8 from '@/assets/garage/game-8.webm';
import game9 from '@/assets/garage/game-9.webm';
import outline from '@/assets/garage/outline.png';
import server0 from '@/assets/garage/server-0.webm';
import server1 from '@/assets/garage/server-1.webm';
import server2 from '@/assets/garage/server-2.webm';
import server3 from '@/assets/garage/server-3.webm';
import server4 from '@/assets/garage/server-4.webm';
import waiting from '@/assets/garage/waiting.webm';

// every clip has to be vp9 with 4:4:4 colors, others jump while a game keeps the graphics
// card busy

/** by the number of guests */
export const SERVER_CLIPS = [server0, server1, server2, server3, server4];
export const DIRECT_CLIPS = [direct0, direct1, direct2, direct3, direct4];

/** what is played on the screens, the seats side by side */
export const GAME_CLIPS = [
  game0,
  game1,
  game2,
  game3,
  game4,
  game5,
  game6,
  game7,
  game8,
  game9
];

export const WAITING_CLIP = waiting;
export const OUTLINE = outline;

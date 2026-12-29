import {
  DIRECT_CLIPS,
  GAME_CLIPS,
  OUTLINE,
  SERVER_CLIPS,
  WAITING_CLIP
} from './clips';
import { getScreenMatrix, SCREENS } from './screens';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

export const MAX_GUESTS = SERVER_CLIPS.length - 1;

const LOOP_SECONDS = 10 / 3;
const FADE_MS = 700;
const FRAME_MS = 30;
const MAX_WIDTH = 1600;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

const UNITS = { room: 0, nextRoom: 1, game: 2, waiting: 3, outline: 4 };

type TScene = { guests: number; isDirect: boolean };

type TRoom = TScene & { video: HTMLVideoElement };

const downloads = new Map<string, Promise<string>>();

const download = async (url: string) => {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Failed to load ${url}`);

  const blob = await response.blob();

  return URL.createObjectURL(blob);
};

// a complete file loops without asking the server again, and is shared by all services
const getFile = (url: string) => {
  const known = downloads.get(url);

  if (known) return known;

  const file = download(url).catch((error) => {
    downloads.delete(url);

    throw error;
  });

  downloads.set(url, file);

  return file;
};

const openVideo = async (url: string) => {
  const video = document.createElement('video');

  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = await getFile(url);

  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(new Error(`Failed to play ${url}`));
  });

  return video;
};

const closeVideo = (video: HTMLVideoElement) => {
  video.pause();
  video.removeAttribute('src');
  video.load();
};

const openImage = async (url: string) => {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Failed to load ${url}`);

  const blob = await response.blob();

  return createImageBitmap(blob);
};

const createProgram = (gl: WebGL2RenderingContext) => {
  const program = gl.createProgram();
  const sources = [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]
  ] as const;

  for (const [type, source] of sources) {
    const shader = gl.createShader(type);

    if (!shader) throw new Error('Failed to create a shader');

    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error('Failed to link the shaders');
  }

  return program;
};

const setUp = (gl: WebGL2RenderingContext) => {
  const program = createProgram(gl);
  const getUniform = (name: string) => gl.getUniformLocation(program, name);
  const position = gl.getAttribLocation(program, 'position');

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  // one triangle that covers the whole canvas
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  for (const [name, unit] of Object.entries(UNITS)) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(getUniform(name), unit);
  }

  gl.uniform1iv(
    getUniform('screenGuests'),
    SCREENS.map(({ guests }) => guests)
  );
  gl.uniform2fv(
    getUniform('masks'),
    SCREENS.flatMap(({ mask }) => [...mask])
  );
  gl.uniformMatrix3fv(
    getUniform('screens'),
    true,
    SCREENS.flatMap(getScreenMatrix)
  );

  return {
    guests: getUniform('guests'),
    nextGuests: getUniform('nextGuests'),
    fade: getUniform('fade')
  };
};

/** undefined where the browser cannot draw it */
export const createGaragePlayer = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    powerPreference: 'low-power'
  });

  if (!gl) return undefined;

  const uniforms = setUp(gl);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  // everyone sees another game each time they connect
  const gameClip =
    GAME_CLIPS[Math.floor(Math.random() * GAME_CLIPS.length)] ?? WAITING_CLIP;
  const screenVideos = new Map<'game' | 'waiting', HTMLVideoElement>();
  let room: TRoom | undefined;
  let nextRoom: TRoom | undefined;
  let wanted: TScene = { guests: 0, isDirect: false };
  let fadeStartedAt = 0;
  let drawnAt = 0;
  let isVisible = true;
  let isLoading = false;
  let isClosed = false;
  let hasOutline = false;
  let frame = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryMs = FIRST_RETRY_MS;

  const canPlay = () =>
    isVisible && !isClosed && !document.hidden && !calm.matches;

  const getVideos = () => {
    const rooms = [room, nextRoom].flatMap((entry) => entry?.video ?? []);

    return [...rooms, ...screenVideos.values()];
  };

  const play = (video: HTMLVideoElement) => {
    // the browser may refuse, the first picture is shown then
    video.play().catch(() => {});
  };

  const upload = (unit: number, source: TexImageSource) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  };

  const uploadVideo = (unit: number, video?: HTMLVideoElement) => {
    if (video && video.readyState >= video.HAVE_CURRENT_DATA) {
      upload(unit, video);
    }
  };

  const getFade = () => {
    if (!nextRoom) return 0;
    if (!canPlay()) return 1;

    const progress = Math.min(1, (performance.now() - fadeStartedAt) / FADE_MS);

    return progress * progress * (3 - 2 * progress);
  };

  const draw = () => {
    if (!room || isClosed) return;

    const ratio = Math.min(2, window.devicePixelRatio);
    const width = Math.min(MAX_WIDTH, Math.round(canvas.clientWidth * ratio));

    if (width > 0 && canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round((width * 9) / 16);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    let fade = getFade();

    if (nextRoom && fade === 1) {
      closeVideo(room.video);
      room = nextRoom;
      nextRoom = undefined;
      fade = 0;
      // somebody else came or left during the change
      load();
    }

    uploadVideo(UNITS.room, room.video);
    uploadVideo(UNITS.nextRoom, nextRoom?.video);
    uploadVideo(UNITS.game, screenVideos.get('game'));
    uploadVideo(UNITS.waiting, screenVideos.get('waiting'));

    gl.uniform1i(uniforms.guests, room.guests);
    gl.uniform1i(uniforms.nextGuests, nextRoom?.guests ?? 0);
    gl.uniform1f(uniforms.fade, fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);

    if (now - drawnAt < FRAME_MS) return;

    drawnAt = now;
    draw();
  };

  const update = () => {
    const isPlaying = canPlay();

    for (const video of getVideos()) {
      if (isPlaying) {
        play(video);
      } else {
        video.pause();
      }
    }

    if (isPlaying && !frame) {
      frame = requestAnimationFrame(tick);
    }

    if (!isPlaying) {
      cancelAnimationFrame(frame);
      frame = 0;
      draw();
    }
  };

  const loadScreen = async (guests: number) => {
    const name = guests === 0 ? 'waiting' : 'game';

    if (screenVideos.has(name)) return;

    const video = await openVideo(guests === 0 ? WAITING_CLIP : gameClip);

    if (isClosed) {
      closeVideo(video);
    } else {
      screenVideos.set(name, video);
    }
  };

  const loadOutline = async () => {
    if (hasOutline) return;

    const image = await openImage(OUTLINE);

    upload(UNITS.outline, image);
    hasOutline = true;
  };

  const loadRoom = async ({ guests, isDirect }: TScene) => {
    const clips = isDirect ? DIRECT_CLIPS : SERVER_CLIPS;
    const clip = clips[guests];

    if (!clip) return;

    const [video] = await Promise.all([
      openVideo(clip),
      loadScreen(guests),
      loadOutline()
    ]);

    if (isClosed) {
      closeVideo(video);

      return;
    }

    if (!room) {
      room = { guests, isDirect, video };

      return;
    }

    // all of them move in the same rhythm, so the new one starts where the old one is
    const seeked = new Promise((resolve) => {
      video.onseeked = resolve;
    });

    video.currentTime = room.video.currentTime % LOOP_SECONDS;
    await seeked;

    if (isClosed) {
      closeVideo(video);

      return;
    }

    nextRoom = { guests, isDirect, video };
    fadeStartedAt = performance.now();
  };

  const load = async () => {
    const isShown =
      room?.guests === wanted.guests && room.isDirect === wanted.isDirect;

    if (isLoading || nextRoom || isShown || isClosed) return;

    isLoading = true;
    clearTimeout(retry);

    try {
      await loadRoom(wanted);
      isLoading = false;
      retryMs = FIRST_RETRY_MS;
      update();
      load();
    } catch {
      isLoading = false;

      if (isClosed) return;

      retry = setTimeout(load, retryMs);
      retryMs = Math.min(MAX_RETRY_MS, retryMs * 2);
    }
  };

  const visibility = new IntersectionObserver((entries) => {
    isVisible = entries.some(({ isIntersecting }) => isIntersecting);
    update();
  });
  const size = new ResizeObserver(draw);

  visibility.observe(canvas);
  size.observe(canvas);
  document.addEventListener('visibilitychange', update);
  calm.addEventListener('change', update);

  return {
    show: (guests: number, isDirect: boolean) => {
      wanted = { guests: Math.min(MAX_GUESTS, guests), isDirect };
      load();
    },
    close: () => {
      isClosed = true;
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      visibility.disconnect();
      size.disconnect();
      document.removeEventListener('visibilitychange', update);
      calm.removeEventListener('change', update);

      for (const video of getVideos()) closeVideo(video);

      const context = gl.getExtension('WEBGL_lose_context');

      context?.loseContext();
    }
  };
};

export type TGaragePlayer = NonNullable<ReturnType<typeof createGaragePlayer>>;

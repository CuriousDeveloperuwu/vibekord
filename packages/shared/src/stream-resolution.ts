const getResWidthHeight = (
  resolution: string | undefined
): { width: number; height: number } => {
  switch (resolution) {
    case '144p':
      return { width: 256, height: 144 };
    case '240p':
      return { width: 320, height: 240 };
    case '360p':
      return { width: 640, height: 360 };
    case '480p':
      return { width: 640, height: 480 };
    case '720p':
      return { width: 1280, height: 720 };
    case '1080p':
      return { width: 1920, height: 1080 };
    case '1440p':
      return { width: 2560, height: 1440 };
    case '2160p':
      return { width: 3840, height: 2160 };
    default:
      return { width: 1280, height: 720 };
  }
};

export { getResWidthHeight };

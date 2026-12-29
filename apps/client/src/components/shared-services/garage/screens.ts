type TPoint = readonly [x: number, y: number];

type TScreen = {
  /** how many guests it takes until somebody plays on it, the host always does */
  guests: number;
  /** where its mask belongs in the picture */
  mask: TPoint;
  /** top left, top right, bottom right, bottom left */
  corners: readonly [TPoint, TPoint, TPoint, TPoint];
};

/** the screens the camera sees, in the order of their masks and of the game clips */
export const SCREENS: readonly [TScreen, TScreen, TScreen] = [
  {
    guests: 4,
    mask: [352, 272],
    corners: [
      [362.9, 315.72],
      [441.29, 281.78],
      [447.32, 328.08],
      [370.52, 363.1]
    ]
  },
  {
    guests: 2,
    mask: [548, 184],
    corners: [
      [571.85, 225.25],
      [636.32, 197.33],
      [638.83, 240.75],
      [575.45, 269.65]
    ]
  },
  {
    guests: 0,
    mask: [988, 180],
    corners: [
      [1008.69, 194.11],
      [1080.99, 218.52],
      [1076.58, 262.68],
      [1005.51, 237.4]
    ]
  }
];

/** turns a point of the picture into one of the screen, both from 0 to 1, row by row */
export const getScreenMatrix = ({ corners }: TScreen) => {
  const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = corners;
  const sumX = ax - bx + cx - dx;
  const sumY = ay - by + cy - dy;
  const [x1, x2, y1, y2] = [bx - cx, dx - cx, by - cy, dy - cy];
  const divisor = x1 * y2 - x2 * y1;
  const g = (sumX * y2 - x2 * sumY) / divisor;
  const h = (x1 * sumY - sumX * y1) / divisor;
  const [a, b, c] = [bx - ax + g * bx, dx - ax + h * dx, ax];
  const [d, e, f] = [by - ay + g * by, dy - ay + h * dy, ay];

  // the inverse, up to a factor that the division in the shader takes out
  return [
    e - f * h,
    c * h - b,
    b * f - c * e,
    f * g - d,
    a - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d
  ];
};

const parseCaptureGeometry = (line: string) => {
  const match =
    /^(source-size|output-size)\t([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(line);
  if (!match) return;

  const [, kind, width, height] = match;
  return { kind, width: Number(width), height: Number(height) };
};

export { parseCaptureGeometry };

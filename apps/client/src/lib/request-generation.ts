const createRequestGeneration = () => {
  let generation = 0;

  const advance = () => ++generation;
  const isCurrent = (attempt: number) => attempt === generation;
  const capture = () => {
    const attempt = generation;
    return () => isCurrent(attempt);
  };

  return { advance, isCurrent, capture };
};

export { createRequestGeneration };

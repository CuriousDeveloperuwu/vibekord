import { lazy } from 'react';

// only people who share or join something need its clips
const LazyGarage = lazy(async () => {
  const { Garage } = await import('./garage');

  return { default: Garage };
});

export { LazyGarage };

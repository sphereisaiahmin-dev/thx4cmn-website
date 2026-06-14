import type { CSSProperties } from 'react';

type RpmSliderStyle = CSSProperties & {
  '--rpm-progress': number;
  '--rpm-red-weight': number;
  '--rpm-green-weight': number;
  '--rpm-blue-weight': number;
};

const clampProgress = (value: number) => {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(Math.max(value, 0), 1);
};

const colorWeight = (dominance: number) => Number((0.4 + dominance * 0.44).toFixed(3));

export const getRpmSliderStyle = (progress: number): RpmSliderStyle => {
  const normalizedProgress = clampProgress(progress);
  const redDominance = Math.max(1 - normalizedProgress * 2, 0);
  const greenDominance = 1 - Math.abs(normalizedProgress - 0.5) * 2;
  const blueDominance = Math.max(normalizedProgress * 2 - 1, 0);

  return {
    '--rpm-progress': normalizedProgress,
    '--rpm-red-weight': colorWeight(redDominance),
    '--rpm-green-weight': colorWeight(greenDominance),
    '--rpm-blue-weight': colorWeight(blueDominance),
  };
};

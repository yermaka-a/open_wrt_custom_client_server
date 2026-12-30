import React from 'react';
import { View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import type { ThemeColors } from '../theme/tokens';

const WIDTH = 300;
const HEIGHT = 92;
const LEFT = 3;
const RIGHT = 297;
const TOP = 8;
const BOTTOM = 82;

function buildPoints(values: number[], maxValue: number): string[][] {
  if (values.length < 2) return [];
  return values.map((value, index) => {
    const x = LEFT + (index / (values.length - 1)) * (RIGHT - LEFT);
    const y = BOTTOM - (Math.max(0, value) / maxValue) * (BOTTOM - TOP);
    return [x.toFixed(1), y.toFixed(1)];
  });
}

function toPath(points: string[][]): string {
  return points.map((point, index) => `${index ? 'L' : 'M'}${point[0]} ${point[1]}`).join(' ');
}

export function Sparkline({
  colors,
  down,
  up,
  height = HEIGHT,
}: {
  colors: ThemeColors;
  down: number[];
  up: number[];
  height?: number;
}) {
  const maxValue = Math.max(10, ...down, ...up);
  const downPoints = buildPoints(down, maxValue);
  const upPoints = buildPoints(up, maxValue);
  const downPath = downPoints.length ? toPath(downPoints) : `M${LEFT} ${BOTTOM} L${RIGHT} ${BOTTOM}`;
  const upPath = upPoints.length ? toPath(upPoints) : `M${LEFT} ${BOTTOM} L${RIGHT} ${BOTTOM}`;
  const areaPath = `${downPath} L${RIGHT} ${BOTTOM} L${LEFT} ${BOTTOM} Z`;
  const gridYs = [16, 40, 64];

  return (
    <View style={{ height }}>
      <Svg width="100%" height={height} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        {gridYs.map((y) => (
          <Line
            key={y}
            x1={LEFT}
            y1={y}
            x2={RIGHT}
            y2={y}
            stroke={colors.chartGrid}
            strokeWidth={1}
            strokeDasharray="2 5"
          />
        ))}
        <Path d={areaPath} fill={colors.accent} opacity={0.1} />
        <Path d={upPath} fill="none" stroke={colors.blue} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
        <Path d={downPath} fill="none" stroke={colors.accent} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

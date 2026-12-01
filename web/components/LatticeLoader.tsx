import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

import './LatticeLoader.css';

type GridSize = 3 | 4;

type PatternDefinition = {
  cells: Array<number | null>;
  loop?: number;
  scale?: number;
  lit?: number;
};

type ResolvedPattern = {
  cells: Array<number | null>;
  loop: number;
  scale: number;
  lit?: number;
};

type LatticeLoaderProps = {
  label?: string;
  doneLabel?: string;
  errorLabel?: string;
  status?: 'working' | 'done' | 'error';
  pattern?: string | PatternDefinition;
  grid?: GridSize;
  shape?: 'square' | 'round';
  color?: string;
  doneColor?: string;
  errorColor?: string;
  cellSize?: number;
  gap?: number;
  fontSize?: number;
  step?: number;
  idleOpacity?: number;
  glow?: boolean;
  glowColor?: string;
  showTimer?: boolean;
  elapsed?: number;
  className?: string;
  style?: CSSProperties;
};

type LatticeLoaderStyle = CSSProperties & {
  [key: `--ll-${string}`]: string | number | undefined;
};

const PATTERNS: Record<string, Partial<Record<GridSize, PatternDefinition>>> = {
  arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7.2, scale: 1 } },
  dots: { 3: { cells: [0, 1, 2, 0, 1, 2, 0, 1, 2], loop: 3, scale: 2.4 } },
  ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 4.8, scale: 1.5 } },
  spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.2, lit: 0.35 } },
  orbit: {
    3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.2 },
    4: {
      cells: [0, 1, 2, 3, 11, null, null, 4, 10, null, null, 5, 9, 8, 7, 6],
      loop: 6,
      scale: 1.2,
      lit: 0.45,
    },
  },
  snake: {
    3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1, lit: 0.35 },
    4: {
      cells: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12],
      loop: 16,
      scale: 1,
      lit: 0.25,
    },
  },
  sweep: {
    4: {
      cells: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6],
      loop: 5,
      scale: 1,
      lit: 0.45,
    },
  },
  spin: {
    4: {
      cells: [0, 0, 1, 1, 0, 0, 1, 1, 3, 3, 2, 2, 3, 3, 2, 2],
      loop: 4,
      scale: 1.6,
      lit: 0.35,
    },
  },
  rain: {
    4: {
      cells: [0, 2, 1, 3, 1, 3, 2, 4, 2, 4, 3, 5, 3, 5, 4, 6],
      loop: 4,
      scale: 1.2,
      lit: 0.35,
    },
  },
  pulse: {
    4: {
      cells: [2, 1, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 2, 1, 1, 2],
      loop: 2.4,
      scale: 2.5,
      lit: 0.45,
    },
  },
};

const DEFAULT_PATTERN: Record<GridSize, string> = { 3: 'orbit', 4: 'sweep' };
const MARKS = {
  3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] },
  4: { done: [7, 8, 10, 13], error: [0, 3, 5, 6, 9, 10, 12, 15] },
} satisfies Record<GridSize, { done: number[]; error: number[] }>;

const resolvePattern = (pattern: string | PatternDefinition, grid: GridSize): ResolvedPattern => {
  let definition: PatternDefinition | undefined;

  if (typeof pattern === 'string') {
    definition = PATTERNS[pattern]?.[grid] ?? PATTERNS[DEFAULT_PATTERN[grid]]?.[grid];
    if (!definition) {
      throw new Error(`Missing default lattice pattern for grid ${grid}.`);
    }
  } else {
    if (!Array.isArray(pattern.cells)) {
      throw new TypeError('A custom lattice pattern must provide a cells array.');
    }
    definition = pattern;
  }

  const cells = Array.from({ length: grid * grid }, (_, index) => definition.cells[index] ?? null);
  const max = Math.max(0, ...cells.filter((value): value is number => value !== null));

  return {
    cells,
    loop: definition.loop ?? max + 4.2,
    scale: definition.scale ?? 1,
    lit: definition.lit,
  };
};

const formatElapsed = (tenths: number): string =>
  tenths < 600
    ? `${(tenths / 10).toFixed(1)}s`
    : `${Math.floor(tenths / 600)}m ${((tenths % 600) / 10).toFixed(1)}s`;

const formatSpokenElapsed = (tenths: number): string =>
  tenths < 600
    ? `${(tenths / 10).toFixed(1)} seconds`
    : `${Math.floor(tenths / 600)} minutes ${((tenths % 600) / 10).toFixed(1)} seconds`;

/**
 * Renders an accessible lattice loader with a stopwatch and terminal status mark.
 *
 * @param props Loader content, appearance, pattern, and timing controls.
 * @returns The lattice loader row.
 * @throws {TypeError} If a custom pattern does not provide a cells array.
 * @throws {Error} If the configured grid has no default pattern.
 */
export default function LatticeLoader({
  label = 'Thinking',
  doneLabel = 'Done in',
  errorLabel = 'Failed after',
  status = 'working',
  pattern = 'orbit',
  grid = 3,
  shape = 'round',
  color = 'currentColor',
  doneColor = '#22c55e',
  errorColor = '#ef4444',
  cellSize = 6,
  gap = 2,
  fontSize = 14,
  step = 90,
  idleOpacity = 0.15,
  glow = false,
  glowColor = '',
  showTimer = true,
  elapsed,
  className = '',
  style,
}: LatticeLoaderProps) {
  const patternGrid: GridSize = grid === 4 ? 4 : 3;
  const resolvedPattern = resolvePattern(pattern, patternGrid);
  const marks = MARKS[patternGrid];
  const delay = step * resolvedPattern.scale;
  const cycle = Math.round(resolvedPattern.loop * delay);

  const timerRef = useRef<HTMLSpanElement | null>(null);
  const elapsedRef = useRef(0);
  const markRef = useRef<'done' | 'error'>('done');
  const mark = status === 'working' ? markRef.current : status;
  markRef.current = mark;
  const [announce, setAnnounce] = useState(`${label}, in progress`);

  const paintTimer = (tenths: number) => {
    elapsedRef.current = tenths;
    if (timerRef.current) {
      timerRef.current.textContent = formatElapsed(tenths);
    }
  };

  useLayoutEffect(() => {
    if (elapsed != null) {
      paintTimer(Math.round(elapsed * 10));
      return undefined;
    }
    if (status !== 'working') {
      return undefined;
    }

    const startedAt = performance.now();
    paintTimer(0);
    const intervalId = setInterval(
      () => paintTimer(Math.floor((performance.now() - startedAt) / 100)),
      100,
    );

    return () => clearInterval(intervalId);
  }, [status, elapsed]);

  useEffect(() => {
    if (status === 'working') {
      setAnnounce(`${label}, in progress`);
      return;
    }

    const terminalLabel = status === 'done' ? doneLabel : errorLabel;
    setAnnounce(`${terminalLabel}${showTimer ? ` ${formatSpokenElapsed(elapsedRef.current)}` : ''}`);
  }, [doneLabel, errorLabel, label, showTimer, status]);

  const rootStyle = Object.assign(
    {
      '--ll-n': patternGrid,
      '--ll-cell': `${cellSize}px`,
      '--ll-gap': `${gap}px`,
      '--ll-font': `${fontSize}px`,
      '--ll-color': color,
      '--ll-mark': status === 'error' ? errorColor : doneColor,
      '--ll-idle': idleOpacity,
      '--ll-glow': glowColor || color,
      '--ll-mark-glow': glowColor || (status === 'error' ? errorColor : doneColor),
      '--ll-cycle': `${cycle}ms`,
    } as LatticeLoaderStyle,
    style,
  );

  return (
    <span
      role="status"
      className={`lattice-loader${className ? ` ${className}` : ''}`}
      data-status={status}
      data-shape={shape}
      data-glow={glow ? '' : undefined}
      style={rootStyle}
    >
      <span className="lattice-loader__grid" aria-hidden="true">
        <span className="lattice-loader__layer lattice-loader__run">
          {resolvedPattern.cells.map((unit, index) => (
            <span
              key={index}
              className="lattice-loader__cell"
              data-hole={unit == null ? '' : undefined}
              data-lit={
                resolvedPattern.lit && resolvedPattern.lit !== 0.62
                  ? Math.round(resolvedPattern.lit * 100)
                  : undefined
              }
              style={unit == null ? undefined : { animationDelay: `${Math.round(unit * delay)}ms` }}
            />
          ))}
        </span>
        <span className="lattice-loader__layer lattice-loader__mark">
          {resolvedPattern.cells.map((_, index) => (
            <span
              key={index}
              className="lattice-loader__cell"
              data-on={marks[mark].includes(index) ? '' : undefined}
            />
          ))}
        </span>
      </span>
      <span className="lattice-loader__label" aria-hidden="true">
        <span className="lattice-loader__text" data-active={status === 'working' ? '' : undefined}>
          {label}
        </span>
        <span className="lattice-loader__text" data-active={status === 'done' ? '' : undefined}>
          {doneLabel}
        </span>
        <span className="lattice-loader__text" data-active={status === 'error' ? '' : undefined}>
          {errorLabel}
        </span>
      </span>
      {showTimer ? (
        <span ref={timerRef} className="lattice-loader__timer" aria-hidden="true">
          0.0s
        </span>
      ) : null}
      <span className="lattice-loader__sr">{announce}</span>
    </span>
  );
}

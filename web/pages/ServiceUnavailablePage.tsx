import { useRef } from 'react';
import { Link } from 'react-router-dom';
import VariableProximity from '../components/VariableProximity';
import { useAppTheme } from './pageChrome';

type ServiceName = 'Payout' | 'Subscription';

/**
 * Shows a temporary availability notice and directs the visitor to Deposit.
 * @param props.service The service route that the visitor attempted to open.
 * @returns A page with an accessible Deposit link.
 */
export function ServiceUnavailablePage(props: { service: ServiceName }) {
  const { service } = props;
  const { colorTheme } = useAppTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const proximityColor = colorTheme === 'dark' ? 'var(--color-secondary)' : 'var(--color-cta)';

  return (
    <section className="mx-auto flex min-h-[min(68vh,48rem)] w-full max-w-6xl items-center justify-center py-8">
      <div
        ref={containerRef}
        className="relative w-full max-w-3xl overflow-hidden rounded-[32px] border border-[var(--app-shell-surface-border)] bg-[var(--app-shell-surface-bg)] p-7 shadow-[var(--shadow-xl)] backdrop-blur-xl sm:p-10"
      >
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[radial-gradient(circle,var(--color-primary)/16%,transparent_70%)]"
          aria-hidden="true"
        />
        <div className="relative z-10 mx-auto w-full max-w-2xl text-center">
          <p
            role="status"
            className="inline-flex items-center rounded-full border border-[var(--app-nav-idle-border)] bg-[var(--app-nav-idle-bg)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-primary)]"
          >
            {service} is temporarily unavailable
          </p>
          <h2 className="mt-8 text-[var(--color-text)]">
            <Link
              to="/deposit"
              className="inline-block cursor-pointer rounded-md text-inherit no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--app-shell-surface-bg)]"
            >
              <VariableProximity
                label="Continue with Deposit"
                className="font-semibold leading-[1.04] tracking-[-0.045em]"
                fromFontVariationSettings="'wght' 430, 'opsz' 32"
                toFontVariationSettings="'wght' 850, 'opsz' 56"
                containerRef={containerRef}
                radius={180}
                falloff="gaussian"
                smoothing={0.16}
                fromColor="var(--color-text)"
                toColor={proximityColor}
                scale={1.025}
                lift={0.025}
                idleWave={false}
                fontSize="clamp(1rem, 6vw, 3.5rem)"
              />
            </Link>
          </h2>
        </div>
      </div>
    </section>
  );
}

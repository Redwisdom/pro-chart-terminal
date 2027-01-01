import type { IChartApi, Logical, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, Time } from 'lightweight-charts';
import type { CrsHolding } from './strategies';

export function createCrsBackground(scale: ReturnType<IChartApi['timeScale']>, dark: boolean) {
  let holdings: CrsHolding[] = [];
  let redraw: (() => void) | undefined;
  const colors = dark
    ? { long: 'rgba(134, 239, 172, 0.15)', short: 'rgba(249, 168, 212, 0.16)' }
    : { long: 'rgba(74, 222, 128, 0.18)', short: 'rgba(244, 114, 182, 0.17)' };

  const renderer: IPrimitivePaneRenderer = {
    draw() {},
    drawBackground(target) {
      const visible = scale.getVisibleLogicalRange();
      if (!visible || !holdings.length) return;
      const origin = scale.logicalToCoordinate(0 as Logical);
      if (origin === null) return;
      const spacing = scale.options().barSpacing;
      target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio, bitmapSize }) => {
        // Shared half-bar boundaries prevent seams at fractional zoom levels.
        const edge = (index: number) => Math.round((origin + (index - 0.5) * spacing) * horizontalPixelRatio);
        for (const { from, to, side } of holdings) {
          if (to < visible.from) continue;
          if (from > visible.to + 1) break;
          const left = Math.max(0, edge(from));
          const right = Math.min(bitmapSize.width, edge(to));
          if (right <= left) continue;
          context.fillStyle = colors[side];
          context.fillRect(left, 0, right - left, bitmapSize.height);
        }
      });
    },
  };
  const views: IPrimitivePaneView[] = [{ zOrder: () => 'bottom', renderer: () => renderer }];
  const primitive: ISeriesPrimitive<Time> = {
    attached({ requestUpdate }) { redraw = requestUpdate; },
    detached() { redraw = undefined; },
    paneViews: () => views,
  };
  return {
    ...primitive,
    setHoldings(next: CrsHolding[]) {
      holdings = next;
      redraw?.();
    },
  };
}

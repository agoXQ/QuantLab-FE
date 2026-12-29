import type { IChartApi, Logical } from 'lightweight-charts';
import type { InspectEvent } from './trainingQuote';

// Resolve a gesture in plot coordinates. A whitespace series can have a time but
// no price, so a crosshair event's seriesData isn't a reliable selection key.
export function inspectTrainingChart(
  canvas: HTMLElement,
  main: IChartApi,
  sub: IChartApi | null,
  bars: readonly { source: { bar_index: number } }[],
  report: (event: InspectEvent) => void,
) {
  let pressed: { x: number; y: number; id: number } | undefined;
  let pointer: PointerEvent | undefined;
  let active = false;
  let frame = 0;

  const leave = () => {
    cancelAnimationFrame(frame);
    canvas.style.removeProperty('--inspect-x');
    if (active) report({ kind: 'leave' });
    active = false;
    pointer = undefined;
  };
  const hit = (event: PointerEvent, target: EventTarget | null = event.target) => {
    if (!(target instanceof Element) || target.closest('button, .ql-pane')) return;
    const owner = target.closest('.tw-pane-scroll') ? sub : main;
    const row = owner
      ?.panes()
      .find((p) => p.getHTMLElement()?.contains(target))
      ?.getHTMLElement();
    if (!owner || !row) return;
    const bounds = row.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    if (x < 0 || x >= owner.paneSize(0).width || event.clientY < bounds.top || event.clientY >= bounds.bottom)
      return;
    const logical = owner.timeScale().coordinateToLogical(x);
    if (logical == null) return;
    const index = Math.round(logical);
    const barIndex = bars[index]?.source.bar_index;
    if (barIndex == null) return;
    const coordinate = main.timeScale().logicalToCoordinate(index as Logical);
    if (coordinate != null && sub) canvas.style.setProperty('--inspect-x', coordinate + 'px');
    return barIndex;
  };
  const move = (event: PointerEvent) => {
    if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 5) pressed = undefined;
    if (event.pointerType === 'touch') return;
    pointer = event;
    refresh(false);
  };
  const refresh = (retest: boolean) => {
    const event = pointer;
    if (!event) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const barIndex = hit(
        event,
        retest ? document.elementFromPoint(event.clientX, event.clientY) : event.target,
      );
      if (barIndex == null) return leave();
      active = true;
      report({ kind: 'move', barIndex });
    });
  };
  const resample = () => {
    refresh(true);
  };
  const down = (event: PointerEvent) => {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !canvas.contains(event.target as Node) ||
      hit(event) == null
    ) {
      pressed = undefined;
      leave();
      return;
    }
    pressed = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const up = (event: PointerEvent) => {
    const start = pressed;
    pressed = undefined;
    if (start?.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5)
      return;
    cancelAnimationFrame(frame);
    const barIndex = hit(event);
    if (barIndex == null) return leave();
    active = true;
    pointer = event.pointerType === 'touch' ? undefined : event;
    report({ kind: 'pin', barIndex });
  };
  const exit = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') leave();
  };
  const cancel = () => {
    pressed = undefined;
    leave();
  };
  const escape = (event: KeyboardEvent) => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      document.querySelector(
        '.tw-popover, .ant-modal-wrap:not([style*="display: none"]), .ant-drawer-open, .ant-select-open',
      )
    )
      return;
    cancel();
    report({ kind: 'reset' });
  };
  const scale = main.timeScale();
  scale.subscribeVisibleLogicalRangeChange(resample);
  scale.subscribeSizeChange(resample);
  canvas.addEventListener('scroll', resample, true);
  canvas.addEventListener('pointermove', move, true);
  canvas.addEventListener('pointerleave', exit);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener('pointercancel', cancel);
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('keydown', escape, true);
  window.addEventListener('blur', cancel);
  return () => {
    cancel();
    scale.unsubscribeVisibleLogicalRangeChange(resample);
    scale.unsubscribeSizeChange(resample);
    canvas.removeEventListener('scroll', resample, true);
    canvas.removeEventListener('pointermove', move, true);
    canvas.removeEventListener('pointerleave', exit);
    canvas.removeEventListener('pointerup', up, true);
    canvas.removeEventListener('pointercancel', cancel);
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('keydown', escape, true);
    window.removeEventListener('blur', cancel);
  };
}

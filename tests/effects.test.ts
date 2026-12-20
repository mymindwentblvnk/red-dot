import { describe, expect, it, vi } from 'vitest';

// A canvas context that accepts every call, so the drawing code can run without a browser.
function fakeCtx() {
  const calls: Record<string, number> = {};
  const grad = { addColorStop: () => {} };
  const ctx: unknown = new Proxy({}, {
    get: (_t, name: string) => {
      if (name === 'createLinearGradient' || name === 'createRadialGradient') return () => grad;
      return (...a: unknown[]) => {
        // like a real canvas: a negative radius throws
        if (name === 'arc' && (a[2] as number) < 0) throw new RangeError('negative radius');
        calls[name] = (calls[name] ?? 0) + 1;
      };
    },
    set: () => true,
  });
  return { ctx, calls };
}

describe('Effects', () => {
  it('draws at every stage of a long run without errors', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 2, innerWidth: 402, innerHeight: 812 });
    vi.stubGlobal('navigator', { vibrate: () => true });
    const { Effects, MILESTONES, milestoneAt } = await import('../lib/client/effects');
    const { ctx } = fakeCtx();
    const canvas = { getContext: () => ctx, width: 0, height: 0 } as unknown as HTMLCanvasElement;
    const fx = new Effects(canvas);
    const dot = { x: 201, y: 406, r: 80 };
    let now = 1000;
    for (let s = 0; s <= 6 * 3600; s += 90) {
      now += 90000;
      fx.frame(now, s, dot, true);
      fx.frame(now + 16, s + 0.016, dot, true);
    }
    // after the run everything fades out
    for (let i = 0; i < 80; i++) fx.frame(now + 1000 + i * 16, 6 * 3600, dot, false);
    fx.reset();
    expect(MILESTONES.every((m, i) => i === 0 || m.s > MILESTONES[i - 1].s)).toBe(true);
    expect(milestoneAt(20)?.label).toContain('Pulsring');
    expect(milestoneAt(14400)?.label).toContain('Pulsar');
    expect(milestoneAt(18000)?.label).toBe('5 Stunden');
    expect(milestoneAt(61)).toBeNull();
  }, 60_000);
});

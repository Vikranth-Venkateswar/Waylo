import { describe, expect, it } from 'vitest';
import { VIDEO_LADDER, scaleShortSide } from './media.processor.service.js';

describe('video ladder', () => {
  it('caps bitrates so a rendition cannot balloon', () => {
    expect(VIDEO_LADDER.map((r) => r.key)).toEqual(['video720', 'video480']);
    for (const r of VIDEO_LADDER) expect(r.maxKbps).toBeLessThanOrEqual(1500);
    expect(VIDEO_LADDER[1].maxKbps).toBeLessThan(VIDEO_LADDER[0].maxKbps);
  });

  it('scales the short side and never upscales', () => {
    const f = scaleShortSide(720);
    expect(f).toContain('min(720,iw)');
    expect(f).toContain('min(720,ih)');
    expect(f).toContain('-2'); // keeps the long side even and in proportion
  });
});

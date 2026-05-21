import { ChaosService } from './chaos.service';
import { ValidationError } from './validation.error';

describe('ChaosService', () => {
  let chaos: ChaosService;

  beforeEach(() => {
    chaos = new ChaosService();
  });

  it('starts without injecting anything', () => {
    expect(chaos.snapshot()).toEqual({ mode: 'none', latencyMs: 0 });
  });

  it('stores a supported mode and latency', () => {
    expect(chaos.configure('latency', 250)).toEqual({
      mode: 'latency',
      latencyMs: 250,
    });
    expect(chaos.snapshot()).toEqual({ mode: 'latency', latencyMs: 250 });
  });

  it('rejects unsupported modes and impossible latencies', () => {
    expect(() => chaos.configure('explode' as never)).toThrow(ValidationError);
    expect(() => chaos.configure('latency', -1)).toThrow(ValidationError);
    expect(() => chaos.configure('latency', 60_001)).toThrow(ValidationError);
    expect(() => chaos.configure('latency', 1.5)).toThrow(ValidationError);
  });

  it('resets to the clean state', () => {
    chaos.configure('timeout');

    chaos.reset();

    expect(chaos.snapshot()).toEqual({ mode: 'none', latencyMs: 0 });
  });
});

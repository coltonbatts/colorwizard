import { expect, it, vi } from 'vitest';
import { wrap, transfer, releaseProxy } from 'comlink';
import { computeValueScale, computeValueScaleFromSorted } from '../valueScale';
import type { ImageProcessorWorker } from './imageProcessor.worker';

// Give the worker entry point a real structured-clone boundary in Node.
const { port1, port2 } = vi.hoisted(() => new MessageChannel());
vi.mock('comlink', async (importOriginal) => {
    const api = await importOriginal<typeof import('comlink')>();
    return { ...api, expose: (worker: ImageProcessorWorker) => api.expose(worker, port1) };
});

it('moves analysis buffers and keeps pixel order available for repeated overlays', async () => {
    await import('./imageProcessor.worker');
    const worker = wrap<ImageProcessorWorker>(port2);
    const send = vi.spyOn(port1, 'postMessage');
    try {
        const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
        const result = await worker.processImageData(transfer(rgba, [rgba.buffer]), 2, 1);
        expect(rgba.byteLength).toBe(0);
        expect(send.mock.calls[0][1]).toHaveLength(6);
        expect([...result.valueBuffer.y]).toEqual([1, 0]);
        expect([...result.sortedLuminances]).toEqual([0, 1]);
        expect(result.sortedOklabL[0]).toBeLessThan(result.sortedOklabL[1]);
        for (const mode of ['Even', 'Percentile'] as const) {
            const scale = computeValueScaleFromSorted(result.sortedLuminances, 2, mode, 0);
            expect(scale).toEqual(computeValueScale(result.valueBuffer.y, 2, mode, 0));
            const map = await worker.generateValueMapData(result.valueBuffer.y, 2, 1, scale.thresholds);
            expect(map[0]).toBeGreaterThan(map[4]);
            expect(send.mock.calls.at(-1)?.[1]).toHaveLength(1);
        }
        expect([...result.valueBuffer.y]).toEqual([1, 0]);
    } finally {
        send.mockRestore();
        worker[releaseProxy]();
        port1.close();
        port2.close();
    }
});

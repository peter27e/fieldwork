/// <reference lib="webworker" />
/**
 * Web Worker shell for Vectors mode: field lines, equipotentials and the Gauss/Ampère integrals
 * (`fieldCompute.ts`) run here so dragging stays smooth. One request at a time; see `requestField`
 * in vectorsMode.ts.
 */
import { computeField, transferables, type FieldRequest } from './sim/fieldCompute';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (e: MessageEvent<FieldRequest>) => {
  const res = computeField(e.data);
  ctx.postMessage(res, transferables(res));
};

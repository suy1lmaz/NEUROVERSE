/// <reference lib="webworker" />
import { BuildPart, buildPart } from './brainBuild';

self.onmessage = (e: MessageEvent<{ step: number; part: BuildPart }>) => {
  const { data, transfer } = buildPart(e.data.part, e.data.step);
  (self as unknown as Worker).postMessage({ part: e.data.part, data }, transfer);
};

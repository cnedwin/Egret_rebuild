// SPDX-License-Identifier: Apache-2.0
// Works out the shapes of a game's models for the check after a playtest (`model-check.mjs`) in a thread of its own, so
// that Wing keeps answering while a model of many triangles is measured. It says that it has begun, then sends each as
// it is done.
import { parentPort, workerData } from 'node:worker_threads';
import { shapeOf } from './model-check.mjs';

parentPort.postMessage({ ready: true });
for (const [index, model] of workerData.models.entries())
  try {
    parentPort.postMessage({ index, shape: shapeOf(model) });
  } catch (error) {
    parentPort.postMessage({ index, error: String(error?.message || error).split('\n')[0] });
  }

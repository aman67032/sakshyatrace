/// <reference lib="webworker" />
import { scanArtifactBatch, type RawArtifactInput } from "@/lib/forensicScanner";

interface WorkerRequest {
  id: number;
  inputs: RawArtifactInput[];
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, inputs } = event.data;
  try {
    const result = await scanArtifactBatch(inputs, undefined, {
      onProgress: (message) => {
        self.postMessage({ id, type: "progress", message });
      },
    });
    self.postMessage({ id, type: "done", result });
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err instanceof Error ? err.message : "Worker scan failed.",
    });
  }
};

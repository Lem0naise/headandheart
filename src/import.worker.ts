import { parseImportFile } from "./importers";

self.onmessage = async ({ data }) => {
  try {
    self.postMessage({
      result: await parseImportFile(data.file, data.options),
    });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "Could not parse the export.",
    });
  }
};

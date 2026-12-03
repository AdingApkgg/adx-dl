import { StorageError } from "../storage/errors";
import { fingerprintChartNotation } from "./official-chart-fingerprint";
import officialChartIndex from "./official-chart-index.json";

const officialFingerprints = new Set(officialChartIndex);

/** Reject a publication if any difficulty matches the reference notation. */
export function assertNoOfficialChartNotation(maidata: Uint8Array): void {
  if (fingerprintChartNotation(maidata).some(digest => officialFingerprints.has(digest))) {
    throw new StorageError(422, "CHART_OFFICIAL_NOTATION");
  }
}

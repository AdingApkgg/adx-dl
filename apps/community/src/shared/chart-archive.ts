import { bytesToHex } from "@noble/hashes/utils.js";

/** Check the path and the first 512 bytes of a file inside a chart package. */
export function isNestedChartArchive(path: string, header: Uint8Array) {
  return /\.(?:zip|adx|7z|rar|tar|tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz|txz)$/iu.test(path) ||
    /^(504b0304|504b0506|504b0708|377abcaf271c|526172211a07|1f8b08)/u.test(bytesToHex(header.subarray(0, 7))) ||
    String.fromCharCode(...header.subarray(257, 262)) === "ustar";
}

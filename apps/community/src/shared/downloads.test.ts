import { expect, test } from "bun:test";
import { downloadPlanFile, publicB2FileExtension, publicB2FileUrl, PUBLIC_B2_DOWNLOAD_ORIGIN } from "./downloads";

const sha256 = "ab".repeat(32);
const url = (suffix: string) => `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${sha256}.${suffix}`;
const file = { path: "source/file.ini", size: 3, sha256 };

test("download plans and URL helpers support exact digest keys with safe source suffixes", () => {
  for (const suffix of ["jpeg", "png", "json", "ini", "flac", "bin", "html", "x", "1234567890abcdef"]) {
    expect(publicB2FileExtension(`${sha256}.${suffix}`)).toBe(suffix);
    expect(publicB2FileUrl(sha256, suffix)).toBe(url(suffix));
    expect(downloadPlanFile.safeParse({ ...file, url: url(suffix) }).success).toBe(true);
  }
});

test("CAS suffix parsing and URL builders reject unsafe suffixes and digests", () => {
  for (const suffix of ["", "abcdefghijklmnopq", "PNG", "p-ng", "png.exe", "png/../x", "png\\x", "png%2fx", "png?x", "png#x", "png\n", "图片"]) {
    expect(publicB2FileExtension(`${sha256}.${suffix}`)).toBeNull();
    expect(() => publicB2FileUrl(sha256, suffix)).toThrow();
    expect(downloadPlanFile.safeParse({ ...file, url: url(suffix) }).success).toBe(false);
  }
  for (const digest of ["a".repeat(63), "a".repeat(65), sha256.toUpperCase(), `${sha256}\n`, `../${sha256}`]) {
    expect(publicB2FileExtension(`${digest}.png`)).toBeNull();
    expect(() => publicB2FileUrl(digest, "png")).toThrow();
    expect(downloadPlanFile.safeParse({ ...file, sha256: digest, url: `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${digest}.png` }).success).toBe(false);
  }
});

test("download plan URLs reject host confusion, normalization, encoded paths and different digests", () => {
  for (const invalid of [
    `https://adxc-s3.saop.cc.evil.invalid/${sha256}.ini`, `https://adxc-s3.saop.cc@evil.invalid/${sha256}.ini`,
    `https://evil.invalid@adxc-s3.saop.cc/${sha256}.ini`, `http://adxc-s3.saop.cc/${sha256}.ini`,
    `https://ADXC-S3.SAOP.CC/${sha256}.ini`, `https://adxc-s3.saop.cc:443/${sha256}.ini`,
    `${PUBLIC_B2_DOWNLOAD_ORIGIN}//${sha256}.ini`, `${PUBLIC_B2_DOWNLOAD_ORIGIN}/a/../${sha256}.ini`,
    `${PUBLIC_B2_DOWNLOAD_ORIGIN}/%2e%2e/${sha256}.ini`, `${PUBLIC_B2_DOWNLOAD_ORIGIN}/%61${sha256.slice(1)}.ini`,
    `${url("ini")}?download=1`, `${url("ini")}#fragment`, `${url("ini")}\n`, `${url("ini")}/extra`,
    `${PUBLIC_B2_DOWNLOAD_ORIGIN}/${"cd".repeat(32)}.ini`, ` ${url("ini")}`,
  ]) expect(downloadPlanFile.safeParse({ ...file, url: invalid }).success).toBe(false);
});

test("empty downloads still require the empty digest and no URL", () => {
  const empty = { ...file, size: 0, sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", url: null };
  expect(downloadPlanFile.safeParse(empty).success).toBe(true);
  expect(downloadPlanFile.safeParse({ ...empty, url: url("bin") }).success).toBe(false);
  expect(downloadPlanFile.safeParse({ ...empty, sha256 }).success).toBe(false);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  cloudTransferMaxMs,
  cloudUploadTimeout,
} from "../src/storage/transferTimeout.ts";

test("クラウド保存の転送待ちはgzipのbase64バイト数に応じて延長し、上限を超えない", () => {
  assert.equal(cloudUploadTimeout(0), 15_000);
  assert.equal(cloudUploadTimeout(6_000_000), 63_000);
  assert.equal(cloudUploadTimeout(15_389_184), 138_114);
  assert.equal(cloudUploadTimeout(50_000_000), cloudTransferMaxMs);
  assert.equal(cloudUploadTimeout(-1), 15_000);
});

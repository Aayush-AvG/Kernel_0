import test from "node:test";
import assert from "node:assert/strict";
import { resolveFacilitySourceMetadata } from "./facility-source-registry";

test("resolves an OpenStreetMap source URL from a legacy reference", () => {
  const result = resolveFacilitySourceMetadata({
    provider: "OPENSTREETMAP",
    sourceRef: "way/123456",
  });

  assert.equal(result.providerLabel, "OpenStreetMap");
  assert.equal(result.providerRef, "way/123456");
  assert.equal(
    result.sourceUrl,
    "https://www.openstreetmap.org/way/123456",
  );
});

test("uses stored source metadata when it exists", () => {
  const result = resolveFacilitySourceMetadata({
    provider: "OPENSTREETMAP",
    sourceRef: "node/123456",
    providerRef: "node/123456",
    sourceUrl: "https://www.openstreetmap.org/node/123456",
  });

  assert.equal(result.sourceUrl, "https://www.openstreetmap.org/node/123456");
});

test("rejects unsafe source URLs", () => {
  const result = resolveFacilitySourceMetadata({
    provider: "OPENSTREETMAP",
    sourceRef: "node/123456",
    sourceUrl: "javascript:alert(1)",
  });

  assert.equal(result.sourceUrl, null);
});

test("preserves unknown provider names without inventing a source URL", () => {
  const result = resolveFacilitySourceMetadata({
    provider: "FUTURE_PROVIDER",
    sourceRef: "FUTURE_PROVIDER:facility-123",
  });

  assert.equal(result.provider, "FUTURE_PROVIDER");
  assert.equal(result.providerLabel, "FUTURE PROVIDER");
  assert.equal(result.sourceUrl, null);
});
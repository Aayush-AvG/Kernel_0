import test from "node:test";
import assert from "node:assert/strict";
import { distanceMeters } from "./distance";

test("returns zero for identical coordinates", () => {
  assert.equal(distanceMeters(27.7172, 85.324, 27.7172, 85.324), 0);
});

test("calculates approximately 111 km for one degree of latitude", () => {
  const distance = distanceMeters(0, 0, 1, 0);

  assert.ok(distance > 111000);
  assert.ok(distance < 111300);
});

test("distance is symmetric", () => {
  const forward = distanceMeters(27.7172, 85.324, 28.0, 85.5);
  const backward = distanceMeters(28.0, 85.5, 27.7172, 85.324);

  assert.ok(Math.abs(forward - backward) < 0.001);
});

test("returns a finite distance for valid global coordinates", () => {
  const distance = distanceMeters(-33.8688, 151.2093, 51.5072, -0.1276);

  assert.ok(Number.isFinite(distance));
  assert.ok(distance > 10000000);
});
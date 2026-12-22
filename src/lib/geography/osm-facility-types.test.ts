import assert from "node:assert/strict";
import test from "node:test";
import {
  facilityType,
  isHealthcareFacility,
  isPotentialFacility,
  isPublicShelterCandidate,
} from "./osm-facility-types";

test("recognizes a health post tagged with amenity=health_post", () => {
  const tags = { amenity: "health_post" };
  assert.equal(isHealthcareFacility(tags), true);
  assert.equal(isPublicShelterCandidate(tags), true);
  assert.equal(facilityType(tags), "Health post");
});

test("recognizes healthcare=health_post", () => {
  const tags = { healthcare: "health_post" };
  assert.equal(isHealthcareFacility(tags), true);
  assert.equal(facilityType(tags), "Health post");
});

test("recognizes hospitals and outpatient clinics", () => {
  assert.equal(facilityType({ amenity: "hospital" }), "Hospital");
  assert.equal(facilityType({ healthcare: "hospital" }), "Hospital");
  assert.equal(facilityType({ amenity: "clinic" }), "Clinic");
  assert.equal(facilityType({ healthcare: "clinic" }), "Clinic");
});

test("recognizes community healthcare-centre variants", () => {
  for (const value of [
    "centre",
    "center",
    "health_centre",
    "health_center",
    "healthcare_centre",
    "healthcare_center",
  ]) {
    const tags = { healthcare: value };
    assert.equal(isHealthcareFacility(tags), true, value);
    assert.equal(facilityType(tags), "Healthcare centre", value);
  }

  for (const value of ["health_centre", "health_center"]) {
    const tags = { amenity: value };
    assert.equal(isHealthcareFacility(tags), true, value);
    assert.equal(facilityType(tags), "Healthcare centre", value);
  }
});

test("keeps schools as potential evacuation facilities, not healthcare facilities", () => {
  const tags = { amenity: "school" };
  assert.equal(isHealthcareFacility(tags), false);
  assert.equal(isPotentialFacility(tags), true);
  assert.equal(isPublicShelterCandidate(tags), true);
});

test("recognizes common public buildings as potential temporary shelter sites", () => {
  for (const tags of [
    { amenity: "community_centre" },
    { amenity: "place_of_worship" },
    { amenity: "townhall" },
    { amenity: "public_building" },
    { leisure: "sports_centre" },
    { leisure: "sports_hall" },
    { building: "public" },
  ]) {
    assert.equal(isPotentialFacility(tags), true, JSON.stringify(tags));
    assert.equal(isPublicShelterCandidate(tags), true, JSON.stringify(tags));
  }
});


test("recognizes additional mapped healthcare services", () => {
  for (const value of ["pharmacy", "blood_bank", "laboratory", "physiotherapist"]) {
    const tags = { healthcare: value };
    assert.equal(isHealthcareFacility(tags), true, value);
    assert.equal(isPotentialFacility(tags), true, value);
    assert.equal(facilityType(tags), "Healthcare facility", value);
  }
});


test("does not classify veterinary-only locations as human healthcare facilities", () => {
  for (const value of ["vet", "veterinary", "animal_hospital"]) {
    assert.equal(isHealthcareFacility({ healthcare: value }), false, value);
    assert.equal(isPotentialFacility({ healthcare: value }), false, value);
  }
});

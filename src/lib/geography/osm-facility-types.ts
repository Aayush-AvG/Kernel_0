/**
 * OpenStreetMap healthcare and emergency-facility classification.
 *
 * These functions deliberately classify healthcare locations as facility
 * candidates. They do not assert that a facility is an operational shelter,
 * has inpatient capacity, or is currently available for evacuation use.
 */

export type OSMFacilityTags = Record<string, string | undefined>;

function tag(tags: OSMFacilityTags, key: string): string {
  return (tags[key] ?? "").trim().toLowerCase();
}

const HEALTH_AMENITIES = new Set([
  "hospital",
  "clinic",
  "doctors",
  "health_post",
  "health_centre",
  "health_center",
  "dentist",
  "pharmacy",
  "blood_bank",
  "laboratory",
  "physiotherapist",
  "optometrist",
]);

const IGNORED_HEALTHCARE_VALUES = new Set([
  "no",
  "vacant",
  "disused",
  "vet",
  "veterinary",
  "animal_hospital",
]);

const HEALTHCARE_VALUES = new Set([
  "hospital",
  "clinic",
  "doctor",
  "health_post",
  "centre",
  "center",
  "health_centre",
  "health_center",
  "healthcare_centre",
  "healthcare_center",
  "pharmacy",
  "blood_bank",
  "laboratory",
  "physiotherapist",
  "optometrist",
  "midwife",
  "nurse",
  "rehabilitation",
]);

export function isHealthcareFacility(tags: OSMFacilityTags): boolean {
  const healthcare = tag(tags, "healthcare");
  const hasHealthcareClassification =
    Boolean(healthcare) && !IGNORED_HEALTHCARE_VALUES.has(healthcare);

  return (
    HEALTH_AMENITIES.has(tag(tags, "amenity")) ||
    HEALTHCARE_VALUES.has(healthcare) ||
    hasHealthcareClassification
  );
}

export function facilityType(tags: OSMFacilityTags): string {
  const amenity = tag(tags, "amenity");
  const healthcare = tag(tags, "healthcare");

  if (amenity === "hospital" || healthcare === "hospital") {
    return "Hospital";
  }

  if (amenity === "health_post" || healthcare === "health_post") {
    return "Health post";
  }

  if (
    amenity === "health_centre" ||
    amenity === "health_center" ||
    healthcare === "centre" ||
    healthcare === "center" ||
    healthcare === "health_centre" ||
    healthcare === "health_center" ||
    healthcare === "healthcare_centre" ||
    healthcare === "healthcare_center"
  ) {
    return "Healthcare centre";
  }

  if (amenity === "clinic" || healthcare === "clinic") {
    return "Clinic";
  }

  if (amenity === "doctors" || healthcare === "doctor") {
    return "Primary care / doctor's office";
  }

  if (amenity === "dentist" || healthcare === "dentist") {
    return "Dental clinic";
  }

  if (HEALTH_AMENITIES.has(amenity) || (healthcare && !IGNORED_HEALTHCARE_VALUES.has(healthcare))) {
    return "Healthcare facility";
  }

  if (tags.emergency === "shelter") {
    return "Emergency shelter";
  }

  if (tags.emergency === "assembly_point") {
    return "Assembly point";
  }

  if (amenity === "shelter") {
    return "Shelter";
  }

  if (tags.social_facility === "shelter") {
    return "Social shelter";
  }

  if (amenity === "school") {
    return "School";
  }

  if (amenity === "community_centre") {
    return "Community centre";
  }

  if (amenity === "place_of_worship") {
    return "Place of worship";
  }

  if (amenity === "townhall") {
    return "Town hall";
  }

  if (amenity === "public_building" || tag(tags, "building") === "public") {
    return "Public building";
  }

  if (["sports_centre", "sports_hall"].includes(tag(tags, "leisure"))) {
    return "Sports facility";
  }

  return "Mapped facility";
}

export function isPotentialFacility(tags: OSMFacilityTags): boolean {
  const amenity = tag(tags, "amenity");

  return (
    isHealthcareFacility(tags) ||
    tags.emergency === "shelter" ||
    tags.emergency === "assembly_point" ||
    amenity === "shelter" ||
    tags.social_facility === "shelter" ||
    amenity === "school" ||
    amenity === "community_centre" ||
    amenity === "place_of_worship" ||
    amenity === "townhall" ||
    amenity === "public_building" ||
    ["sports_centre", "sports_hall"].includes(tag(tags, "leisure")) ||
    tag(tags, "building") === "public"
  );
}

export function isPublicShelterCandidate(tags: OSMFacilityTags): boolean {
  return (
    isHealthcareFacility(tags) ||
    tags.emergency === "shelter" ||
    tags.emergency === "assembly_point" ||
    tag(tags, "amenity") === "shelter" ||
    tags.social_facility === "shelter" ||
    tag(tags, "amenity") === "school" ||
    tag(tags, "amenity") === "community_centre" ||
    tag(tags, "amenity") === "place_of_worship" ||
    tag(tags, "amenity") === "townhall" ||
    tag(tags, "amenity") === "public_building" ||
    ["sports_centre", "sports_hall"].includes(tag(tags, "leisure")) ||
    tag(tags, "building") === "public"
  );
}

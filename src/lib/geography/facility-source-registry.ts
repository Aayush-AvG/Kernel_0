export type FacilitySourceMetadata = {
  provider: string;
  providerLabel: string;
  sourceUrl: string | null;
  providerRef: string;
};

type FacilitySourceDefinition = {
  label: string;
  buildSourceUrl?: (providerRef: string) => string | null;
};

/**
 * Source metadata registry.
 *
 * OpenStreetMap is the currently integrated discovery provider.
 * New providers should be registered here when their real ingestion
 * adapters are implemented.
 */
const FACILITY_SOURCES: Record<string, FacilitySourceDefinition> = {
  OPENSTREETMAP: {
    label: "OpenStreetMap",
    buildSourceUrl: (providerRef) => {
      const cleanRef = providerRef.replace(/^\/+/, "");

      if (!/^(node|way|relation)\/\d+$/.test(cleanRef)) {
        return null;
      }

      return `https://www.openstreetmap.org/${cleanRef}`;
    },
  },
};

function safeHttpUrl(value: string | null | undefined) {
  if (!value) return null;

  try {
    const parsed = new URL(value);

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveFacilitySourceMetadata(input: {
  provider: string;
  sourceRef: string;
  providerRef?: string | null;
  sourceUrl?: string | null;
}): FacilitySourceMetadata {
  const provider = input.provider.trim().toUpperCase();
  const definition = FACILITY_SOURCES[provider];
  const providerRef = input.providerRef || input.sourceRef;

  const derivedUrl =
    input.sourceUrl ??
    definition?.buildSourceUrl?.(providerRef) ??
    null;

  return {
    provider,
    providerLabel:
      definition?.label ??
      provider.replaceAll("_", " "),
    sourceUrl: safeHttpUrl(derivedUrl),
    providerRef,
  };
}
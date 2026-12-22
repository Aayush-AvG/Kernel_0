"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type OperationalSummary = {
  incident: {
    id: string;
    title: string;
    severity: number;
    status: string;
    updatedAt: string;
    centerLatitude: number | null;
    centerLongitude: number | null;
    roadNetworkStatus: "PENDING" | "RUNNING" | "READY" | "DEGRADED" | "FAILED";
    facilityDiscoveryStatus: "PENDING" | "RUNNING" | "READY" | "DEGRADED" | "FAILED";
    roadNetworkError: string | null;
    facilityDiscoveryError: string | null;
    geographyUpdatedAt: string | null;
  };
  evacuation: {
    totalRequests: number;
    pendingRequests: number;
    assignedRequests: number;
    evacuatedRequests: number;
    cancelledRequests: number;
    peopleAwaiting: number;
    peopleAssigned: number;
  };
  shelters: {
    total: number;
    occupied: number;
    capacity: number;
    available: number;
  };
  network: {
    totalRoads: number;
    closedRoads: number;
  };
  reports: {
    total: number;
    awaitingReview: number;
  };
  activity: {
    id: string;
    action: string;
    summary: string;
    createdAt: string;
  }[];
  lastUpdated: string;
};

export function useOperationalSummary(incidentId: string) {
  const [data, setData] = useState<OperationalSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controllerRef.current?.abort();

    const controller = new AbortController();
    controllerRef.current = controller;

    setRefreshing(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/operational?incidentId=${encodeURIComponent(incidentId)}`,
        {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to refresh operational data.",
        );
      }

      setData(result as OperationalSummary);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;

      setError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred.",
      );
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [incidentId]);

  useEffect(() => {
    setData(null);
    setLoading(true);
    void refresh();

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      controllerRef.current?.abort();
    };
  }, [refresh]);

  return { data, loading, refreshing, error, refresh };
}
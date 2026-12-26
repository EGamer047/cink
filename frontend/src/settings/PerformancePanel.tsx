import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { apiRequest } from "../api";
import { useSettingsSectionActivity } from "./sectionActivity";
import "./performance-panel.css";

type RouteMetrics = {
  route: string;
  method: string;
  count: number;
  errors: number;
  p50_ms: number;
  p95_ms: number;
};

type PerformanceSnapshot = {
  window_seconds: number;
  capacity: number;
  sample_count: number;
  routes: RouteMetrics[];
  scheduler: {
    submitted: number; max_instance_skips: number; missed: number; errors: number;
    delay_samples: number; capacity: number; submission_p50_ms: number | null; submission_p95_ms: number | null;
  } | null;
  filesystem_queue: {
    waiting: number; acquired: number; cancelled: number; errors: number;
    wait_samples: number; capacity: number;
    wait_p50_ms: number | null; wait_p95_ms: number | null; wait_max_ms: number | null;
  } | null;
};

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

/** Render only for administrators. The API independently enforces authorization. */
export function PerformancePanel() {
  const active = useSettingsSectionActivity();
  const [snapshot, setSnapshot] = useState<PerformanceSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const timeout = setTimeout(() => current.abort(), 60000);
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest<PerformanceSnapshot>("performance", "GET", undefined, current.signal);
      if (request === generation.current) setSnapshot(data);
    } catch (e) {
      if (request === generation.current) setError(current.signal.aborted ? "Refresh timed out." :
        e instanceof Error ? e.message : "Unable to load performance metrics.");
    } finally {
      clearTimeout(timeout);
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    return () => { generation.current++; controller.current?.abort(); };
  }, [active, refresh]);

  return <Stack gap="3" className="performance-panel" as="section" aria-labelledby="performance-title">
    <Flex justify="space-between" align="center" gap="3" wrap="wrap">
      <Box>
        <Text as="h3" id="performance-title" fontWeight="semibold">API performance</Text>
        <Text className="info-note">Recent process-local request timings. Refresh manually for a new snapshot.</Text>
      </Box>
      <Button type="button" variant="outline" disabled={loading} onClick={() => void refresh()}>
        {loading ? "Refreshing…" : "Refresh metrics"}
      </Button>
    </Flex>
    <Text className="info-note">Only route templates, methods, status counts and durations are sampled. Actual URLs, query strings and payloads are excluded. Samples reset when the service restarts.</Text>
    {error && <Text role="alert" color="fg.error">{error}{snapshot && " Previous snapshot shown."}</Text>}
    {snapshot && <>
      {snapshot.scheduler && <section aria-label="Scheduler performance">
        <Text as="h4" fontWeight="semibold">Scheduler</Text>
        <Text className="info-note">
          Since service start · {number.format(snapshot.scheduler.submitted)} submitted · {number.format(snapshot.scheduler.max_instance_skips)} skipped for concurrency · {number.format(snapshot.scheduler.missed)} missed · {number.format(snapshot.scheduler.errors)} errors
        </Text>
        <Text className="info-note">
          Submission delay p50 / p95 · {snapshot.scheduler.submission_p50_ms == null ? "No samples" :
            `${number.format(snapshot.scheduler.submission_p50_ms)} / ${number.format(snapshot.scheduler.submission_p95_ms ?? 0)} ms`}
          {" · "}{number.format(snapshot.scheduler.delay_samples)} recent samples
        </Text>
      </section>}
      {snapshot.filesystem_queue && <section aria-label="Filesystem queue performance">
        <Text as="h4" fontWeight="semibold">Filesystem queue</Text>
        <Text className="info-note">
          {number.format(snapshot.filesystem_queue.waiting)} waiting · {number.format(snapshot.filesystem_queue.acquired)} acquired · {number.format(snapshot.filesystem_queue.cancelled)} cancelled · {number.format(snapshot.filesystem_queue.errors)} errors
        </Text>
        <Text className="info-note">
          Successful lock wait p50 / p95 · {snapshot.filesystem_queue.wait_p50_ms == null ? "No samples" :
            `${number.format(snapshot.filesystem_queue.wait_p50_ms)} / ${number.format(snapshot.filesystem_queue.wait_p95_ms ?? 0)} ms`}
          {" · "}{number.format(snapshot.filesystem_queue.wait_samples)} recent samples
        </Text>
      </section>}
      <Text role="status" fontSize="sm">
        {number.format(snapshot.sample_count)} samples · Last {number.format(snapshot.window_seconds / 60)} minutes · Cap {number.format(snapshot.capacity)}
      </Text>
      {snapshot.routes.length ? <div className="performance-table-scroll" tabIndex={0} role="region" aria-label="API performance by route">
        <table>
          <thead><tr><th scope="col">Method</th><th scope="col">Route</th><th scope="col">Requests</th>
            <th scope="col">p50 (ms)</th><th scope="col">p95 (ms)</th><th scope="col">5xx</th></tr></thead>
          <tbody>{snapshot.routes.map(row => <tr key={row.method + " " + row.route}>
            <td>{row.method}</td><th scope="row">{row.route}</th><td>{number.format(row.count)}</td>
            <td>{number.format(row.p50_ms)}</td><td>{number.format(row.p95_ms)}</td><td>{number.format(row.errors)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <Text>No requests have been sampled in this window.</Text>}
    </>}
    {!snapshot && !error && <Text role="status">Loading performance metrics…</Text>}
  </Stack>;
}

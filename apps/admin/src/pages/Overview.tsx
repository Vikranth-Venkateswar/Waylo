import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get } from '../api';
import { Badge, Card, DayChart, num, PageHeader, QueryState, Select, Stat, Table } from '../ui';

interface Overview {
  days: number;
  users: { total: number; new: number; active24h: number; activeInWindow: number; suspended: number };
  posts: { total: number; new: number };
  activities: { total: number; completedInWindow: number; distanceKmInWindow: number };
  groups: { total: number; live: number };
  moderation: { openReports: number };
  ads: { activeCampaigns: number; impressions: number; clicks: number; ctr: number };
  series: { signups: { day: string; count: number }[]; activities: { day: string; count: number }[] };
  activitiesByType: { type: string; count: number }[];
}

interface Health {
  status: string;
  uptimeSec: number;
  environment: string;
  node: string;
  memoryMb: { rss: number; heapUsed: number };
  database: { status: string; ms: number };
  redis: { status: string; ms: number };
  storage: { status: string; ms: number };
  queues: { mediaProcessing: Record<string, number> | null };
  media: Record<string, number>;
  maps: { enabled: boolean; today: number; cap: number; usedPct: number };
  integrations: Record<string, boolean>;
}

const INTEGRATIONS: Record<string, string> = { googleMaps: 'Google Maps', email: 'Email (SMTP)', sms: 'SMS', pushFcm: 'Push: Android (FCM)', pushApns: 'Push: iPhone (APNs)', pushExpo: 'Push: Expo' };

export function OverviewPage() {
  const [days, setDays] = useState('30');
  const overview = useQuery({ queryKey: ['/admin/analytics/overview', days], queryFn: () => get<Overview>('/admin/analytics/overview', { days }) });
  const health = useQuery({ queryKey: ['/admin/system/health'], queryFn: () => get<Health>('/admin/system/health'), refetchInterval: 30_000 });
  const o = overview.data;
  const h = health.data;

  return (
    <>
      <PageHeader title="Overview" hint="Platform totals and service health. Counts only: no individual locations or routes appear anywhere in this dashboard.">
        <Select label="Period" value={days} onChange={setDays} options={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]} />
      </PageHeader>

      <QueryState q={overview} />
      {o && (
        <>
          <div className="stats">
            <Stat label="Users" value={num(o.users.total)} sub={`${num(o.users.new)} new in ${o.days} days`} />
            <Stat label="Active in last 24 h" value={num(o.users.active24h)} sub={`${num(o.users.activeInWindow)} active in ${o.days} days`} />
            <Stat label="Completed activities" value={num(o.activities.completedInWindow)} sub={`${num(o.activities.distanceKmInWindow)} km in ${o.days} days`} />
            <Stat label="Posts" value={num(o.posts.total)} sub={`${num(o.posts.new)} new`} />
            <Stat label="Group rides" value={num(o.groups.total)} sub={`${num(o.groups.live)} live now`} />
            <Stat label="Open reports" value={num(o.moderation.openReports)} sub={`${num(o.users.suspended)} suspended accounts`} />
            <Stat label="Ad impressions" value={num(o.ads.impressions)} sub={`${num(o.ads.clicks)} clicks · ${o.ads.ctr}% CTR`} />
            <Stat label="Active campaigns" value={num(o.ads.activeCampaigns)} />
          </div>
          <div className="grid cols-2">
            <Card>
              <DayChart label="New sign-ups per day" data={o.series.signups.map((d) => ({ day: d.day, value: d.count }))} />
            </Card>
            <Card>
              <DayChart label="Completed activities per day" data={o.series.activities.map((d) => ({ day: d.day, value: d.count }))} />
            </Card>
          </div>
          <Card title={`Activities by type (last ${o.days} days)`}>
            <Table rows={o.activitiesByType} rowKey={(r) => r.type} empty="No completed activities in this period." columns={[{ head: 'Type', cell: (r) => r.type }, { head: 'Completed', cell: (r) => num(r.count), align: 'right', width: '140px' }]} />
          </Card>
        </>
      )}

      <Card title="System health" actions={h && <Badge value={h.status} />}>
        <QueryState q={health} />
        {h && (
          <div className="grid cols-2">
            <dl className="kv">
              <dt>Database</dt>
              <dd><Badge value={h.database.status} /> <span className="muted">{h.database.ms} ms</span></dd>
              <dt>Redis</dt>
              <dd><Badge value={h.redis.status} /> <span className="muted">{h.redis.ms} ms</span></dd>
              <dt>Media storage</dt>
              <dd><Badge value={h.storage.status} /> <span className="muted">{h.storage.ms} ms</span></dd>
              <dt>Media queue</dt>
              <dd>{h.queues.mediaProcessing ? Object.entries(h.queues.mediaProcessing).map(([k, v]) => `${v} ${k}`).join(' · ') : 'unavailable'}</dd>
              <dt>Media files</dt>
              <dd>{Object.entries(h.media).map(([k, v]) => `${num(v)} ${k}`).join(' · ') || 'none'}</dd>
              <dt>Server</dt>
              <dd className="muted">{h.environment} · Node {h.node} · up {Math.floor(h.uptimeSec / 3600)} h {Math.floor((h.uptimeSec % 3600) / 60)} min · {h.memoryMb.rss} MB</dd>
            </dl>
            <dl className="kv">
              <dt>Google Maps today</dt>
              <dd>{h.maps.enabled ? `${num(h.maps.today)} of ${num(h.maps.cap)} requests (${h.maps.usedPct}%)` : 'not configured'}</dd>
              {Object.entries(h.integrations).map(([k, on]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt>{INTEGRATIONS[k] ?? k}</dt>
                  <dd><Badge value={on ? 'configured' : 'not configured'} tone={on ? 'good' : 'neutral'} /></dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Card>
    </>
  );
}

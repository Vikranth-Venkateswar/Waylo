import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get } from '../api';
import { Badge, Button, Card, date, DayChart, num, PageHeader, QueryState, Stat, Table } from '../ui';
import { CampaignSelect } from './shared';

interface Daily {
  day: string;
  impressions: number;
  clicks: number;
  ctr: number;
}
interface CampaignReport {
  campaign: { id: string; name: string; status: string; startsAt: string; endsAt: string; sponsor: { name: string } };
  totals: { impressions: number; clicks: number; ctr: number; impressionCap: number | null; capUsedPct: number | null; eventParticipants: number; eventCompletions: number };
  ads: { id: string; headline: string; placement: string; status: string; impressions: number; clicks: number; ctr: number }[];
  events: { id: string; title: string; kind: string; published: boolean; participantCount: number }[];
  daily: Daily[];
}
interface EventReport {
  totals: { participants: number; completed: number; completionRatePct: number; totalProgress: number; averageProgress: number };
  joinsByDay: { day: string; joins: number }[];
}

function downloadCsv(name: string, rows: (string | number)[][]): void {
  const csv = rows.map((r) => r.map((c) => (typeof c === 'string' && /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : String(c))).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportingPage() {
  const [campaignId, setCampaignId] = useState('');
  const [eventId, setEventId] = useState<string | null>(null);
  const report = useQuery({ queryKey: ['/admin/reporting/campaigns', campaignId], queryFn: () => get<CampaignReport>(`/admin/reporting/campaigns/${campaignId}`), enabled: campaignId !== '' });
  const r = report.data;

  return (
    <>
      <PageHeader title="Reporting" hint="What a sponsor is told about a campaign: totals by day. Reports never contain who saw an ad, and never any location.">
        <CampaignSelect
          value={campaignId}
          onChange={(id) => {
            setCampaignId(id);
            setEventId(null);
          }}
        />
        {r && (
          <Button onClick={() => downloadCsv(`waylo-${r.campaign.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`, [['day', 'impressions', 'clicks', 'ctr_percent'], ...r.daily.map((d) => [d.day, d.impressions, d.clicks, d.ctr])])}>
            Download CSV
          </Button>
        )}
      </PageHeader>

      {!campaignId && <p className="empty">Choose a campaign to see its delivery.</p>}
      {campaignId && <QueryState q={report} />}
      {r && (
        <>
          <p className="muted">
            {r.campaign.sponsor.name} · {date(r.campaign.startsAt)} – {date(r.campaign.endsAt)} · <Badge value={r.campaign.status} />
          </p>
          <div className="stats">
            <Stat label="Impressions" value={num(r.totals.impressions)} sub={r.totals.impressionCap ? `${r.totals.capUsedPct}% of ${num(r.totals.impressionCap)} cap` : 'No cap'} />
            <Stat label="Clicks" value={num(r.totals.clicks)} />
            <Stat label="Click-through rate" value={`${r.totals.ctr}%`} />
            <Stat label="Event participants" value={num(r.totals.eventParticipants)} sub={`${num(r.totals.eventCompletions)} completed a goal`} />
          </div>
          <div className="grid cols-2">
            <Card><DayChart label="Impressions per day" data={r.daily.map((d) => ({ day: d.day, value: d.impressions }))} /></Card>
            <Card><DayChart label="Clicks per day" data={r.daily.map((d) => ({ day: d.day, value: d.clicks }))} /></Card>
          </div>
          <Card title="Ads">
            <Table
              rows={r.ads}
              rowKey={(a) => a.id}
              empty="This campaign has no ads."
              columns={[
                { head: 'Ad', cell: (a) => a.headline },
                { head: 'Placement', cell: (a) => (a.placement === 'homeFeed' ? 'Home feed' : 'Stories') },
                { head: 'Status', cell: (a) => <Badge value={a.status} /> },
                { head: 'Impressions', cell: (a) => num(a.impressions), align: 'right' },
                { head: 'Clicks', cell: (a) => num(a.clicks), align: 'right' },
                { head: 'CTR', cell: (a) => `${a.ctr}%`, align: 'right' },
              ]}
            />
          </Card>
          {r.events.length > 0 && (
            <Card title="Sponsored events">
              <Table
                rows={r.events}
                rowKey={(e) => e.id}
                columns={[
                  { head: 'Event', cell: (e) => e.title },
                  { head: 'Kind', cell: (e) => e.kind },
                  { head: 'State', cell: (e) => <Badge value={e.published ? 'published' : 'draft'} /> },
                  { head: 'Joined', cell: (e) => num(e.participantCount), align: 'right' },
                  { head: '', cell: (e) => <Button onClick={() => setEventId(e.id)}>Participation</Button>, align: 'right' },
                ]}
              />
              {eventId && <EventPanel id={eventId} />}
            </Card>
          )}
          <Card title="By day">
            <Table
              rows={[...r.daily].reverse()}
              rowKey={(d) => d.day}
              empty="No impressions recorded yet."
              columns={[
                { head: 'Day (UTC)', cell: (d) => date(d.day) },
                { head: 'Impressions', cell: (d) => num(d.impressions), align: 'right' },
                { head: 'Clicks', cell: (d) => num(d.clicks), align: 'right' },
                { head: 'CTR', cell: (d) => `${d.ctr}%`, align: 'right' },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}

function EventPanel({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['/admin/reporting/events', id], queryFn: () => get<EventReport>(`/admin/reporting/events/${id}`) });
  const e = q.data;
  return (
    <div className="grid" style={{ marginTop: 14 }}>
      <QueryState q={q} />
      {e && (
        <>
          <div className="stats">
            <Stat label="Participants" value={num(e.totals.participants)} />
            <Stat label="Completed the goal" value={num(e.totals.completed)} sub={`${e.totals.completionRatePct}% of participants`} />
            <Stat label="Combined progress" value={num(e.totals.totalProgress)} sub={`${num(e.totals.averageProgress)} average each`} />
          </div>
          <DayChart label="People joining per day" data={e.joinsByDay.map((d) => ({ day: d.day, value: d.joins }))} height={90} />
        </>
      )}
    </div>
  );
}

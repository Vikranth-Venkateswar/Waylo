import { CalendarPlus, ChevronLeft, ChevronRight, Clock, Repeat, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { addDays, day, plural, todayIst, weekday } from '../format';
import type { ScheduleDay } from '../types';
import { Button, cx, Field } from '../ui';

export const MAX_DATES = 366;
export const MAX_TIMES = 12;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAYS: [number, string][] = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
];

/** Adds slots to a schedule; keeps dates sorted and times unique and sorted. */
export function mergeSlots(schedule: ScheduleDay[], add: ScheduleDay[]): ScheduleDay[] {
  const map = new Map(schedule.map((d) => [d.date, new Set(d.times)]));
  for (const d of add) {
    const set = map.get(d.date) ?? new Set<string>();
    for (const t of d.times) set.add(t);
    map.set(d.date, set);
  }
  return [...map.entries()]
    .filter(([, t]) => t.size > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, t]) => ({ date, times: [...t].sort() }));
}

export function scheduleProblem(schedule: ScheduleDay[]): string | null {
  if (schedule.length > MAX_DATES) return `Up to ${MAX_DATES} dates can be scheduled. Remove some (past dates first).`;
  const crowded = schedule.find((d) => d.times.length > MAX_TIMES);
  if (crowded) return `${day(crowded.date)} has ${crowded.times.length} time slots; the limit is ${MAX_TIMES} per date.`;
  return null;
}

function TimeChips({ times, onRemove, label }: { times: string[]; onRemove: (t: string) => void; label: (t: string) => string }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {times.map((t) => (
        <li key={t} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pr-1 pl-2.5 text-[13px] font-medium tabular">
          <Clock className="size-3 text-ink-3" aria-hidden />
          {t}
          <button type="button" className="grid size-5 place-items-center rounded-full text-ink-3 hover:bg-bad-soft hover:text-bad" aria-label={label(t)} onClick={() => onRemove(t)}>
            <X className="size-3" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function TimesInput({ times, onChange, label }: { times: string[]; onChange: (t: string[]) => void; label: string }) {
  const [draft, setDraft] = useState('09:00');
  const add = () => {
    if (TIME_RE.test(draft) && !times.includes(draft) && times.length < MAX_TIMES) onChange([...times, draft].sort());
  };
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <input type="time" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={label} className="!w-36" />
        <Button onClick={add} disabled={!TIME_RE.test(draft) || times.includes(draft) || times.length >= MAX_TIMES}>
          Add time
        </Button>
      </div>
      {times.length > 0 && <TimeChips times={times} onRemove={(t) => onChange(times.filter((x) => x !== t))} label={(t) => `Remove ${t}`} />}
    </div>
  );
}

/** Repeats chosen times on chosen weekdays for a number of weeks. */
function RepeatHelper({ onAdd, onClose }: { onAdd: (days: ScheduleDay[]) => void; onClose: () => void }) {
  const today = todayIst();
  const [from, setFrom] = useState(today);
  const [weeks, setWeeks] = useState('4');
  const [days, setDays] = useState<number[]>([6, 0]);
  const [times, setTimes] = useState<string[]>(['09:00']);
  const n = Number.parseInt(weeks, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && Number.isInteger(n) && n >= 1 && n <= 52 && days.length > 0 && times.length > 0;

  const dates = (): string[] => {
    if (!valid) return [];
    const start = from < today ? today : from;
    const out: string[] = [];
    for (let i = 0; i < n * 7; i++) {
      const d = addDays(start, i);
      if (days.includes(weekday(d))) out.push(d);
    }
    return out;
  };
  const preview = dates();

  return (
    <div className="grid gap-4 rounded-xl border border-[color-mix(in_srgb,var(--brand)_30%,var(--line))] bg-brand-soft/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold">
          <Repeat className="size-4 text-accent" aria-hidden /> Repeat weekly
        </h3>
        <button type="button" className="icon-btn size-8" aria-label="Close weekly helper" onClick={onClose}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starting from">
          <input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="For how many weeks" hint="1 to 52">
          <input inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value.replace(/\D/g, ''))} maxLength={2} />
        </Field>
      </div>
      <fieldset className="grid gap-2">
        <legend className="field-label mb-2">On these days</legend>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map(([d, label]) => (
            <label key={d} className={cx('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition-colors', days.includes(d) ? 'border-brand bg-brand text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-brand')}>
              <input type="checkbox" className="sr-only" checked={days.includes(d)} onChange={(e) => setDays((list) => (e.target.checked ? [...list, d] : list.filter((x) => x !== d)))} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <span className="field-label">At these times</span>
        <TimesInput times={times} onChange={setTimes} label="Time to repeat" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-[13px] text-ink-2">{valid ? `Adds ${plural(times.length * preview.length, 'slot')} on ${plural(preview.length, 'date')}.` : 'Choose at least one day and one time.'}</span>
        <Button kind="primary" disabled={!valid || preview.length === 0} onClick={() => onAdd(preview.map((date) => ({ date, times })))}>
          Add to schedule
        </Button>
      </div>
    </div>
  );
}

const ym = (d: string) => d.slice(0, 7);
function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const dt = new Date(Date.UTC(y, m - 1 + by, 1));
  return dt.toISOString().slice(0, 7);
}

/** Month grid, Monday first, marking dates that have slots. */
function MonthCalendar({ month, setMonth, value, selected, onSelect }: { month: string; setMonth: (m: string) => void; value: ScheduleDay[]; selected: string; onSelect: (d: string) => void }) {
  const today = todayIst();
  const first = `${month}-01`;
  const lead = (weekday(first) + 6) % 7; // Monday = 0
  const [y, m] = month.split('-').map(Number) as [number, number];
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDate = new Map(value.map((d) => [d.date, d.times.length]));
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const title = new Date(`${first}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const monthSlots = value.filter((d) => ym(d.date) === month).reduce((n, d) => n + d.times.length, 0);

  return (
    <div className="rounded-xl border border-line bg-surface p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <div className="text-center">
          <div className="text-[14px] font-semibold" aria-live="polite">
            {title}
          </div>
          <div className="text-xs text-ink-3">{monthSlots ? plural(monthSlots, 'slot') : 'No slots'}</div>
        </div>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-ink-3" aria-hidden>
        {WEEKDAYS.map(([, l]) => (
          <div key={l} className="py-1">
            {l}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" role="grid" aria-label={`Schedule for ${title}`}>
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const n = byDate.get(d) ?? 0;
          const past = d < today;
          const isSel = d === selected;
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              aria-selected={isSel}
              aria-label={`${day(d, true)}${n ? `, ${plural(n, 'slot')}` : ', no slots'}${past ? ' (past)' : ''}`}
              onClick={() => onSelect(d)}
              className={cx(
                'relative grid aspect-square min-h-9 place-items-center rounded-lg text-[13px] tabular transition-colors',
                isSel ? 'bg-brand font-semibold text-white' : n ? 'bg-brand-soft font-semibold text-accent hover:bg-[color-mix(in_srgb,var(--brand)_22%,transparent)]' : 'text-ink-2 hover:bg-surface-2',
                past && !isSel && 'opacity-45',
                d === today && !isSel && 'ring-1 ring-brand ring-inset',
              )}
            >
              {Number(d.slice(8))}
              {n > 0 && <span className={cx('absolute bottom-1 text-[9px] leading-none font-bold', isSel ? 'text-white/90' : 'text-accent')}>{n > 1 ? `${n}` : '•'}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ScheduleEditor({ value, onChange }: { value: ScheduleDay[]; onChange: (s: ScheduleDay[]) => void }) {
  const today = todayIst();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [month, setMonth] = useState(() => ym(value.find((d) => d.date >= today)?.date ?? today));
  const [showRepeat, setShowRepeat] = useState(false);
  const past = value.filter((d) => d.date < today);
  const upcoming = value.filter((d) => d.date >= today);
  const slotCount = upcoming.reduce((n, d) => n + d.times.length, 0);
  const problem = scheduleProblem(value);
  const sel = value.find((d) => d.date === date);

  const setTimes = (d: string, times: string[]) => onChange(times.length ? value.map((x) => (x.date === d ? { ...x, times } : x)) : value.filter((x) => x.date !== d));
  const canAddOne = /^\d{4}-\d{2}-\d{2}$/.test(date) && TIME_RE.test(time);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="field-label">Schedule</span>
          <div className="text-[13px] text-ink-3">{upcoming.length ? `${plural(upcoming.length, 'upcoming date')}, ${plural(slotCount, 'time slot')}.` : 'No upcoming dates. Guests can only book the dates and times you add here.'}</div>
        </div>
        <Button icon={Repeat} onClick={() => setShowRepeat((s) => !s)} aria-expanded={showRepeat}>
          {showRepeat ? 'Hide weekly helper' : 'Repeat weekly…'}
        </Button>
      </div>

      {showRepeat && (
        <RepeatHelper
          onClose={() => setShowRepeat(false)}
          onAdd={(days) => {
            onChange(mergeSlots(value, days));
            setShowRepeat(false);
            if (days[0]) setMonth(ym(days[0].date));
          }}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <MonthCalendar
          month={month}
          setMonth={setMonth}
          value={value}
          selected={date}
          onSelect={(d) => {
            setDate(d);
          }}
        />
        <div className="grid content-start gap-4">
          <div className="grid gap-3 rounded-xl border border-line bg-surface-2/60 p-4">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <CalendarPlus className="size-4 text-accent" aria-hidden /> Add a time slot
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Date" className="min-w-40 flex-1">
                <input
                  type="date"
                  value={date}
                  min={today}
                  onChange={(e) => {
                    setDate(e.target.value);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setMonth(ym(e.target.value));
                  }}
                />
              </Field>
              <Field label="Time" className="w-32">
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
              <Button kind="primary" disabled={!canAddOne} onClick={() => onChange(mergeSlots(value, [{ date, times: [time] }]))}>
                Add slot
              </Button>
            </div>
            <p className="text-xs text-ink-3">Tip: pick a date on the calendar, then add as many times as you run that day.</p>
          </div>

          {date && (
            <div className="grid gap-2 rounded-xl border border-line p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13.5px] font-semibold">{day(date, true)}</div>
                {sel && (
                  <Button small kind="ghost" icon={Trash2} onClick={() => onChange(value.filter((x) => x.date !== date))}>
                    Remove date
                  </Button>
                )}
              </div>
              {sel ? <TimeChips times={sel.times} onRemove={(t) => setTimes(date, sel.times.filter((x) => x !== t))} label={(t) => `Remove ${t} on ${date}`} /> : <p className="text-[13px] text-ink-3">No slots on this date yet.</p>}
            </div>
          )}
        </div>
      </div>

      {upcoming.length > 0 && (
        <details className="group rounded-xl border border-line">
          <summary className="cursor-pointer list-none px-4 py-3 text-[13.5px] font-medium select-none">
            <span className="inline-flex items-center gap-2">
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden /> All upcoming dates ({upcoming.length})
            </span>
          </summary>
          <ul className="max-h-72 overflow-y-auto border-t border-line">
            {upcoming.map((d) => (
              <li key={d.date} className="grid items-center gap-2 border-b border-line px-4 py-2.5 last:border-b-0 sm:grid-cols-[180px_minmax(0,1fr)_auto]">
                <button
                  type="button"
                  className="text-left text-[13px] font-medium hover:text-accent"
                  onClick={() => {
                    setDate(d.date);
                    setMonth(ym(d.date));
                  }}
                >
                  {day(d.date, true)}
                </button>
                <TimeChips times={d.times} onRemove={(t) => setTimes(d.date, d.times.filter((x) => x !== t))} label={(t) => `Remove ${t} on ${d.date}`} />
                <Button small kind="ghost" onClick={() => onChange(value.filter((x) => x.date !== d.date))}>
                  Remove date
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {past.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
          <span className="text-[13px] text-ink-3">{plural(past.length, 'past date')} in this schedule.</span>
          <Button small onClick={() => onChange(value.filter((d) => d.date >= today))}>
            Remove past dates
          </Button>
        </div>
      )}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      <p className="field-hint">Times are Indian time. Removing a slot does not cancel bookings already made for it.</p>
    </div>
  );
}

import { Bed, ChevronDown, FlaskConical, Mountain, Plus, ShoppingBag } from 'lucide-react';
import { useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { cx, Menu } from './ui';

export function TestModeNote() {
  return (
    <div className="flex items-center justify-center gap-2 border-b border-[color-mix(in_srgb,var(--warn-dot)_30%,transparent)] bg-warn-soft px-4 py-1.5 text-center text-xs text-ink-2" role="note">
      <FlaskConical className="size-3.5 shrink-0 text-warn" aria-hidden />
      <span>
        <strong className="font-semibold text-ink">Test mode:</strong> payments are simulated. No real money is charged or refunded.
      </span>
    </div>
  );
}

export function BrandMark({ className }: { className?: string }) {
  const id = `wm${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg viewBox="0 0 32 32" className={cx('shrink-0 drop-shadow-[0_6px_14px_rgba(47,123,255,0.45)]', className)} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2F7BFF" />
          <stop offset="1" stopColor="#6A5CFF" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path d="M7 10l4 13 5-9 5 9 4-13" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}


export function NewListingMenu({ compact }: { compact?: boolean }) {
  const navigate = useNavigate();
  return (
    <Menu
      label="New listing"
      triggerClass="btn btn-primary"
      trigger={
        <>
          <Plus className="size-4" aria-hidden />
          <span className={compact ? 'hidden sm:inline' : undefined}>New listing</span>
          <ChevronDown className="hidden size-3.5 opacity-80 sm:block" aria-hidden />
        </>
      }
      items={[
        { label: 'Stay', hint: 'Hotel, homestay, campsite…', icon: Bed, onSelect: () => navigate('/listings/stays/new') },
        { label: 'Gear product', hint: 'Sold cash on delivery', icon: ShoppingBag, onSelect: () => navigate('/listings/gear/new') },
        { label: 'Experience', hint: 'Treks, tours, activities', icon: Mountain, onSelect: () => navigate('/listings/experiences/new') },
      ]}
    />
  );
}


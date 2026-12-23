import { useId, useRef } from 'react';
import { periodName } from '../../lib/student';
import { CalendarIcon, CheckIcon, ChevronDownIcon } from '../Icons';
import { usePopover } from '../usePopover';

interface PeriodMenuProps {
  periods: readonly string[];
  value: string;
  onChange: (periodo: string) => void;
}

export function PeriodMenu({ periods, value, onChange }: PeriodMenuProps) {
  const current = useRef<HTMLButtonElement>(null);
  const { open, setOpen, root, trigger, onBlur } = usePopover(current);
  const panelId = useId();

  return (
    <div className="period" ref={root} onBlur={onBlur}>
      <button
        ref={trigger}
        type="button"
        className="account__trigger period__trigger"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Período: ${periodName(value)}`}
        onClick={() => setOpen(!open)}
      >
        <CalendarIcon size={15} />
        <span className="period__name">{periodName(value)}</span>
        <ChevronDownIcon size={14} className="account__chevron" />
      </button>
      <div id={panelId} className={`account__menu period__menu${open ? ' account__menu--open' : ''}`}>
        {periods.map((periodo) => (
          <button
            key={periodo}
            ref={periodo === value ? current : undefined}
            type="button"
            className="period__option"
            aria-current={periodo === value}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
              if (periodo !== value) onChange(periodo);
            }}
          >
            {periodName(periodo)}
            {periodo === value && <CheckIcon size={15} />}
          </button>
        ))}
      </div>
    </div>
  );
}

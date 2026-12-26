import { Group } from '@sharkord/ui';
import { memo, useCallback } from 'react';

type TPreferenceSelectProps = {
  label: string;
  description?: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
};

const PreferenceSelect = memo(
  ({
    label,
    description,
    value,
    options,
    onChange
  }: TPreferenceSelectProps) => {
    const handleChange = useCallback(
      (event: React.ChangeEvent<HTMLSelectElement>) =>
        onChange(event.currentTarget.value),
      [onChange]
    );

    return (
      <Group label={label} description={description}>
        <select
          aria-label={label}
          className="w-fit min-w-48 max-w-full rounded border border-border bg-background px-2 py-1 text-sm text-foreground"
          value={value}
          onChange={handleChange}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Group>
    );
  }
);

export { PreferenceSelect };

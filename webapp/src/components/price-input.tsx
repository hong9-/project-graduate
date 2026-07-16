import { Input } from "@/components/ui/input";
import { stripCommas, withCommas } from "@/lib/format";

/**
 * Numeric input that keeps thousands separators applied while typing.
 * `value` is the raw digit string ("1234567"); display shows "1,234,567".
 */
export function PriceInput({
  value,
  onChange,
  placeholder,
  disabled,
  invalid,
  id,
}: {
  value: string;
  onChange: (digits: string) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      value={withCommas(value)}
      onChange={(e) => onChange(stripCommas(e.target.value))}
    />
  );
}

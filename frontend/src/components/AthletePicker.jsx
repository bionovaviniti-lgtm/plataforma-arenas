// Campo de busca de atleta (combobox acessível)
import { useEffect, useId, useState } from 'react';
import { api } from '../lib/api.js';

export default function AthletePicker({ value, onChange, label, exclude = [] }) {
  const [text, setText] = useState(value?.fullName || '');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const excludeKey = exclude.join(',');

  useEffect(() => {
    setText(value?.fullName || '');
  }, [value]);

  useEffect(() => {
    if (!open || text.length < 2 || text === value?.fullName) return undefined;
    const t = setTimeout(async () => {
      const { data } = await api.get(`/admin/athletes?search=${encodeURIComponent(text)}&pageSize=8&active=true`);
      const skip = excludeKey ? excludeKey.split(',').map(Number) : [];
      setResults(data.items.filter((a) => !skip.includes(a.id)));
      setActive(0);
    }, 200);
    return () => clearTimeout(t);
  }, [text, open, value, excludeKey]);

  const pick = (a) => {
    onChange(a);
    setText(a.fullName);
    setOpen(false);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        className="input"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Digite o nome"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (value) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, results.length - 1));
          else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0));
          else if (e.key === 'Enter' && open && results[active]) {
            e.preventDefault();
            pick(results[active]);
          }
        }}
      />
      {open && results.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-line bg-white py-1 shadow-lg">
          {results.map((a, i) => (
            <li
              key={a.id}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? 'bg-sand' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(a);
              }}
            >
              {a.fullName}
              {a.nickname && <span className="text-muted"> · {a.nickname}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

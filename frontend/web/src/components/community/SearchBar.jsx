import React, { useEffect, useState } from 'react';

/** Search box that reports its value 300 ms after typing stops. */
export default function SearchBar({ placeholder, onSearch, initial = '' }) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => onSearch(value.trim()), 300);
    return () => clearTimeout(t);
  }, [value, onSearch]);
  return (
    <input
      type="search"
      className="form-input community-search"
      placeholder={placeholder}
      aria-label={placeholder}
      value={value}
      onChange={(e) => setValue(e.target.value)}
    />
  );
}

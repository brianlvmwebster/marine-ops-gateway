const labels = ['Lightspeed Job ID', 'Lightspeed job status', 'Customer approval', 'Lightspeed status'] as const;

/** Imported metadata occupies its own paragraph. Leave ambiguous/freeform text intact. */
export function repairLineNotes(value: string, maximum = 4000) {
  const paragraphs = value.split(/\r?\n[ \t]*\r?\n/);
  const fields: {label: string; value: string}[] = [];
  const metadata = new Set<number>();
  for (const label of labels) {
    const matches = paragraphs.flatMap((text, index) => {
      const prefix = label + ': ';
      return text.startsWith(prefix) && !/[\r\n]/.test(text)
        ? [{index, value: text.slice(prefix.length)}] : [];
    });
    if (matches.length === 1) {
      fields.push({label, value: matches[0].value});
      metadata.add(matches[0].index);
    }
  }
  const notes = paragraphs.filter((_, index) => !metadata.has(index)).join('\n\n');
  return {
    fields,
    notes: fields.length ? notes : value,
    // Keep the original bytes on unchanged saves; keep source identity first on edits.
    withNotes(next: string) {
      if (next === (fields.length ? notes : value)) return value;
      return [...paragraphs.filter((_, index) => metadata.has(index)), next].filter(Boolean).join('\n\n');
    },
    notesLimit: maximum - (metadata.size ? paragraphs.filter((_, index) => metadata.has(index)).join('\n\n').length + 2 : 0),
  };
}

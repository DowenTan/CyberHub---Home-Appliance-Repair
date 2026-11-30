import { useRef, useState } from 'react';

export function useFormSave() {
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  async function save(write) {
    if (pending.current) return false;
    pending.current = true;
    setSaving(true);
    setSaveError('');
    try {
      await write();
      return true;
    } catch (error) {
      setSaveError(error.message || 'Could not save changes. Please try again.');
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { save, saving, saveError, clearSaveError: () => setSaveError('') };
}

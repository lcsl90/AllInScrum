import type { ProfileInput } from '@allinscrum/protocol';
import { type FormEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { useProfile } from '../profile/ProfileContext.tsx';
import { ProfileFields } from '../profile/ProfileEditor.tsx';
import { useSessionClient } from '../realtime/SessionClientContext.tsx';
import { Button } from '../ui/Button.tsx';
import { errorMessage } from '../ui/error-messages.ts';
import styles from './ProfileDialog.module.css';

interface ProfileDialogProps {
  readonly player: ProfileInput;
  readonly online: boolean;
  readonly onClose: () => void;
}

export function ProfileDialog({ player, online, onClose }: ProfileDialogProps) {
  const client = useSessionClient();
  const { updateProfile } = useProfile();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [changes, setChanges] = useState<Partial<ProfileInput>>({});
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  // Unbearbeitete Felder folgen auch Änderungen aus einem zweiten Tab.
  const draft = { name: player.name, avatar: player.avatar, ...changes };
  const name = draft.name.trim();
  const changed = name !== player.name || draft.avatar !== player.avatar;
  const canSave = online && changed && name !== '' && !processingPhoto && !saving;
  const message = online ? error : 'Verbindung unterbrochen …';

  function edit(next: Partial<ProfileInput>) {
    setError(null);
    setChanges((current) => ({ ...current, ...next }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const profile = { name, avatar: draft.avatar };
    const response = await client.setProfile(profile);
    setSaving(false);
    if (!response.ok) {
      setError(errorMessage(response.error));
      return;
    }
    updateProfile(profile);
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <form className={styles.form} onSubmit={save}>
        <h2 id={titleId} className={styles.title}>
          Profil bearbeiten
        </h2>
        <fieldset className={styles.fields} disabled={saving || processingPhoto}>
          <ProfileFields
            profile={draft}
            updateProfile={edit}
            onPhotoProcessing={setProcessingPhoto}
          />
        </fieldset>
        {message && (
          <p role="alert" className={styles.error}>
            {message}
          </p>
        )}
        <div className={styles.actions}>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Abbrechen
          </Button>
          <Button variant="primary" type="submit" disabled={!canSave}>
            Speichern
          </Button>
        </div>
      </form>
    </dialog>
  );
}
